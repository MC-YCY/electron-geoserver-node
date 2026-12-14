import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import type {
  ActionResult,
  HealthCheckResult,
  ServiceId,
  ServiceLogEvent,
  ServiceRuntimeStatus,
  ServiceStatus,
  ServicesConfig,
} from '@gis/shared'
import { httpProbe, tcpProbe } from '@gis/health-check'
import { findPortHolders, isPortFree } from '@gis/port-manager'
import type { AppLogger } from '@gis/log-manager'
import {
  buildDefinitions,
  expandArgs,
  type ServiceCredential,
  type ServiceDefinition,
} from './definitions'
import { canStart, canStop, dependencySatisfied, isBusy, transition } from './state-machine'
import { terminateProcessTree } from './process-tree'

export interface ServiceManagerOptions {
  config: ServicesConfig
  logger: AppLogger
  logDir: string
  dataDir: string
  /** 随包服务目录（services/） */
  servicesDir: string
  /** 程序根目录 */
  appRoot: string
  credentials?: Partial<Record<ServiceId, ServiceCredential>>
  autoRestart?: boolean
  /** 部分必需服务启动失败时，是否回滚本次已启动的服务（默认 true） */
  rollbackOnPartialFailure?: boolean
  /** 周期性存活探测间隔；0 表示关闭（默认 20s） */
  healthIntervalMs?: number
  onStatusChange?: (services: ServiceRuntimeStatus[]) => void
  onLog?: (event: ServiceLogEvent) => void
}

interface RuntimeState {
  definition: ServiceDefinition
  status: ServiceStatus
  pid: number | null
  child: ChildProcess | null
  managedByApp: boolean
  startedAt: number | null
  health: HealthCheckResult | null
  lastHealthAt: string | null
  lastExitCode: number | null
  errorCode: string | null
  errorMessage: string | null
  stopping: boolean
  restartCount: number
  opChain: Promise<unknown>
  healthTimer: NodeJS.Timeout | null
  stdoutPath: string | null
  stderrPath: string | null
  stdoutStream: fs.WriteStream | null
  stderrStream: fs.WriteStream | null
}

const MAX_AUTO_RESTARTS = 3

/**
 * 服务编排器：唯一允许创建、停止服务进程的地方（方案 §2.2 / §4.2）。
 * 页面只能通过 IPC 调用，不允许自行 spawn。
 */
export class ServiceManager {
  private readonly states = new Map<ServiceId, RuntimeState>()
  private readonly logger: AppLogger
  private readonly logDir: string
  private readonly dataDir: string
  private readonly servicesDir: string
  private readonly appRoot: string
  private readonly config: ServicesConfig
  private readonly credentials: Partial<Record<ServiceId, ServiceCredential>>
  private readonly autoRestart: boolean
  private readonly rollbackOnPartialFailure: boolean
  private readonly healthIntervalMs: number
  private readonly onStatusChange?: (services: ServiceRuntimeStatus[]) => void
  private readonly onLog?: (event: ServiceLogEvent) => void
  private disposed = false

  constructor(options: ServiceManagerOptions) {
    this.logger = options.logger
    this.logDir = options.logDir
    this.dataDir = options.dataDir
    this.servicesDir = options.servicesDir
    this.appRoot = options.appRoot
    this.config = options.config
    this.credentials = options.credentials ?? {}
    this.autoRestart = options.autoRestart ?? false
    this.rollbackOnPartialFailure = options.rollbackOnPartialFailure ?? true
    this.healthIntervalMs = options.healthIntervalMs ?? 20_000
    this.onStatusChange = options.onStatusChange
    this.onLog = options.onLog

    fs.mkdirSync(this.logDir, { recursive: true })

    const definitions = buildDefinitions(this.config, {
      credentials: this.credentials,
      paths: this.definitionPaths(),
    })
    for (const definition of definitions) {
      this.states.set(definition.id, {
        definition,
        status: 'unknown',
        pid: null,
        child: null,
        managedByApp: false,
        startedAt: null,
        health: null,
        lastHealthAt: null,
        lastExitCode: null,
        errorCode: null,
        errorMessage: null,
        stopping: false,
        restartCount: 0,
        opChain: Promise.resolve(),
        healthTimer: null,
        stdoutPath: null,
        stderrPath: null,
        stdoutStream: null,
        stderrStream: null,
      })
    }
  }

  /** 本应用启动的服务 PID，供端口占用者判定使用 */
  getOwnedPids(): Set<number> {
    const pids = new Set<number>()
    for (const state of this.states.values()) {
      if (state.managedByApp && state.pid) pids.add(state.pid)
    }
    return pids
  }

  /**
   * 端口归属判定线索。
   * 服务进程可能重派生，spawn 得到的 PID 与真正持有 socket 的 PID 不一致，
   * 因此除 PID 外再提供「该端口期望的可执行文件」用于兜底比对（只做标记，绝不据此结束进程）。
   */
  getProcessHints(): { pids: Set<number>; executableByPort: Map<number, string> } {
    const pids = new Set<number>()
    const executableByPort = new Map<number, string>()
    for (const state of this.states.values()) {
      if (state.managedByApp && state.pid) pids.add(state.pid)
      const { definition } = state
      if (definition.mode === 'managed' && definition.executableRealPath) {
        executableByPort.set(definition.port, definition.executableRealPath)
      }
    }
    return { pids, executableByPort }
  }

  /**
   * 端口被本服务自己的进程占用时，接管为运行中。
   * 归属判断与端口页保持一致：PID 命中，或可执行文件路径命中。
   */
  private async adoptOwnedProcess(state: RuntimeState, assumeBusy = false): Promise<boolean> {
    const { definition } = state
    if (definition.mode !== 'managed' || !definition.installed || state.child) return false

    if (!assumeBusy && (await isPortFree(definition.port, { host: definition.host }))) {
      // 端口已空闲则说明进程真的退出了，清掉过期的冲突状态
      if (state.status === 'port-conflict') {
        this.setStatus(state, 'stopped', { errorCode: null, errorMessage: null })
      }
      return false
    }

    const holders = await findPortHolders(definition.port, { ownedPids: this.getOwnedPids() })
    const normalize = (value: string): string => path.normalize(value).toLowerCase()
    const expected = definition.executableRealPath
    const ownHolder = holders.find(
      (holder) =>
        holder.ownedByApp ||
        Boolean(
          expected &&
            holder.executablePath &&
            normalize(holder.executablePath) === normalize(expected)
        )
    )
    if (!ownHolder) return false

    state.child = null
    state.pid = ownHolder.pid
    state.managedByApp = true
    state.startedAt = state.startedAt ?? Date.now()
    this.setStatus(state, 'checking', { errorCode: null, errorMessage: null })

    const health = await this.probeDefinition(definition)
    state.health = health
    state.lastHealthAt = health.checkedAt
    if (health.ok) {
      this.setStatus(state, 'running', { errorCode: null, errorMessage: null })
    } else if (health.reachable) {
      this.setStatus(state, 'degraded', { errorCode: health.code, errorMessage: health.detail })
    } else {
      this.setStatus(state, 'failed', { errorCode: health.code, errorMessage: health.detail })
    }
    if (health.ok || health.reachable) this.startHealthTimer(state)
    return true
  }

  private definitionPaths() {
    return {
      servicesDir: this.servicesDir,
      dataDir: this.dataDir,
      appRoot: this.appRoot,
    }
  }

  private emitStatus(): void {
    this.onStatusChange?.(this.getStatuses())
  }

  private setStatus(
    state: RuntimeState,
    next: ServiceStatus,
    patch: Partial<RuntimeState> = {}
  ): void {
    const previous = state.status
    if (previous !== next) {
      try {
        transition(previous, next)
      } catch (error) {
        // 运行时必须以真实情况为准；记录异常迁移但不阻断状态更新
        this.logger.warn(
          'service-manager',
          'status.illegal-transition',
          (error as Error).message,
          { serviceId: state.definition.id, from: previous, to: next }
        )
      }
    }
    Object.assign(state, patch)
    state.status = next
    if (previous !== next) {
      this.logger.info('service-manager', 'status.changed', `${state.definition.name}: ${previous} → ${next}`, {
        serviceId: state.definition.id,
        from: previous,
        to: next,
      })
      this.emitStatus()
    } else {
      this.emitStatus()
    }
  }

  private clearHealthTimer(state: RuntimeState): void {
    if (state.healthTimer) {
      clearInterval(state.healthTimer)
      state.healthTimer = null
    }
  }

  private startHealthTimer(state: RuntimeState): void {
    if (this.healthIntervalMs <= 0) return
    this.clearHealthTimer(state)
    state.healthTimer = setInterval(() => {
      if (this.disposed) return
      if (state.status !== 'running' && state.status !== 'degraded') return
      void this.passiveLivenessProbe(state)
    }, this.healthIntervalMs)
    state.healthTimer.unref?.()
  }

  /** 周期探测只做 TCP 存活，避免高频 SQL / 地图请求（方案 §4.4） */
  private async passiveLivenessProbe(state: RuntimeState): Promise<void> {
    const { definition } = state
    const result = await tcpProbe(definition.host, definition.port, 1500)
    state.lastHealthAt = result.checkedAt

    if (!result.reachable) {
      // 只有异常时才用 TCP 结果覆盖，避免把「SELECT 1 成功」降级成「端口可连接」
      state.health = result
      if (state.status === 'running' || state.status === 'degraded') {
        this.setStatus(state, 'failed', {
          errorCode: 'liveness-lost',
          errorMessage: '端口不再响应，服务可能已退出',
        })
        // 接管的进程没有 child 句柄，失活时需手动清掉 PID，避免误判归属
        if (!state.child) {
          state.pid = null
          state.managedByApp = false
          state.startedAt = null
        }
        this.clearHealthTimer(state)
      }
      return
    }

    // 外部实例恢复后自动回到正确状态，不用等用户手动刷新
    if (definition.mode === 'external' && state.status !== 'running') {
      await this.refreshExternal(state)
      return
    }

    this.emitStatus()
  }

  async init(): Promise<void> {
    // 启动前清理上次异常退出/强制结束遗留的本应用服务进程，避免端口被旧进程占用
    await this.forceKillRemaining()

    for (const state of this.states.values()) {
      const { definition } = state
      if (definition.mode === 'disabled') {
        this.setStatus(state, 'stopped', {
          errorCode: 'disabled',
          errorMessage: '该服务已在配置中禁用',
        })
        continue
      }
      if (definition.mode === 'managed' && !definition.installed) {
        this.setStatus(state, 'not-installed', {
          errorCode: 'not-installed',
          errorMessage: definition.installHint ?? '未安装',
        })
        continue
      }
      if (definition.mode === 'external') {
        await this.refreshExternal(state)
        continue
      }
      this.setStatus(state, 'stopped')
    }
  }

  /**
   * 主动重新探测所有外部服务。
   * 外部实例可能被系统服务重启、换端口或崩溃，缓存状态会过期，
   * 因此「刷新状态」必须真的去探测，而不是只读上次结果。
   */
  async refreshAll(): Promise<ServiceRuntimeStatus[]> {
    for (const state of this.states.values()) {
      if (state.definition.mode === 'external') {
        await this.refreshExternal(state)
        continue
      }
      // 端口冲突可能只是自家遗留进程：刷新时重新按归属接管
      if (state.definition.mode === 'managed' && state.status === 'port-conflict') {
        await this.adoptOwnedProcess(state)
      }
    }
    return this.getStatuses()
  }

  private async refreshExternal(state: RuntimeState): Promise<void> {
    const result = await this.probeDefinition(state.definition)
    state.health = result
    state.lastHealthAt = result.checkedAt
    if (result.ok) {
      this.setStatus(state, 'running', {
        startedAt: state.startedAt ?? Date.now(),
        managedByApp: false,
        errorCode: null,
        errorMessage: null,
      })
      this.startHealthTimer(state)
      return
    }
    if (result.reachable) {
      this.setStatus(state, 'degraded', {
        managedByApp: false,
        errorCode: result.code,
        errorMessage: result.detail,
      })
      this.startHealthTimer(state)
      return
    }
    this.setStatus(state, 'stopped', {
      managedByApp: false,
      errorCode: result.code,
      errorMessage: result.detail,
      startedAt: null,
    })
  }

  private async probeDefinition(definition: ServiceDefinition): Promise<HealthCheckResult> {
    switch (definition.healthKind) {
      case 'http': {
        if (!definition.healthPath) {
          return tcpProbe(definition.host, definition.port)
        }
        const url = `http://${definition.host}:${definition.port}${definition.healthPath}`
        return httpProbe(url)
      }
      default:
        return tcpProbe(definition.host, definition.port)
    }
  }

  getStatuses(): ServiceRuntimeStatus[] {
    return [...this.states.values()].map((state) => this.toRuntimeStatus(state))
  }

  getStatus(id: ServiceId): ServiceRuntimeStatus | null {
    const state = this.states.get(id)
    return state ? this.toRuntimeStatus(state) : null
  }

  private toRuntimeStatus(state: RuntimeState): ServiceRuntimeStatus {
    const { definition } = state
    const uptimeSeconds =
      state.startedAt && (state.status === 'running' || state.status === 'degraded')
        ? Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000))
        : null

    return {
      id: definition.id,
      name: definition.name,
      description: definition.description,
      mode: definition.mode,
      required: definition.required,
      status: state.status,
      host: definition.host,
      port: definition.port,
      pid: state.pid,
      managedByApp: state.managedByApp,
      startedAt: state.startedAt ? new Date(state.startedAt).toISOString() : null,
      uptimeSeconds,
      lastHealthAt: state.lastHealthAt,
      lastExitCode: state.lastExitCode,
      errorCode: state.errorCode,
      errorMessage: state.errorMessage,
      version: null,
      dependencies: definition.dependencies,
      health: state.health,
      executablePath: definition.executableLabel,
      installed: definition.installed,
      updatedAt: new Date().toISOString(),
    }
  }

  private async withLock<T>(id: ServiceId, fn: () => Promise<T>): Promise<T> {
    const state = this.states.get(id)
    if (!state) throw new Error(`未知服务：${id}`)
    const run = state.opChain.then(fn, fn)
    state.opChain = run.catch(() => undefined)
    return run
  }

  async healthCheck(id: ServiceId): Promise<HealthCheckResult> {
    const state = this.states.get(id)
    if (!state) {
      return {
        ok: false,
        reachable: false,
        level: 'tcp',
        latencyMs: 0,
        checkedAt: new Date().toISOString(),
        detail: `未知服务：${id}`,
        code: 'not-configured',
      }
    }
    const result = await this.probeDefinition(state.definition)
    state.health = result
    state.lastHealthAt = result.checkedAt

    if (state.status !== 'starting' && state.status !== 'stopping') {
      if (result.ok && (state.status === 'degraded' || state.status === 'running')) {
        this.setStatus(state, 'running', { errorCode: null, errorMessage: null })
      } else if (result.reachable && (state.status === 'running' || state.status === 'degraded')) {
        this.setStatus(state, 'degraded', {
          errorCode: result.code,
          errorMessage: result.detail,
        })
      } else if (!result.reachable && state.definition.mode !== 'managed') {
        this.setStatus(state, 'stopped', {
          errorCode: result.code,
          errorMessage: result.detail,
        })
      } else {
        this.emitStatus()
      }
    }
    return result
  }

  async start(id: ServiceId): Promise<ActionResult> {
    return this.withLock(id, () => this.doStart(id))
  }

  private async doStart(id: ServiceId): Promise<ActionResult> {
    const startedAt = Date.now()
    const state = this.states.get(id)
    if (!state) return { ok: false, code: 'UNKNOWN_SERVICE', message: `未知服务：${id}` }
    const { definition } = state
    // 通过函数读取，避免 await 之后被 TS 的窄化结果误导
    const statusNow = (): ServiceStatus => state.status

    if (definition.mode === 'disabled') {
      return { ok: false, code: 'DISABLED', message: `${definition.name} 已在配置中禁用` }
    }
    if (isBusy(statusNow()) || statusNow() === 'running') {
      return { ok: true, message: `${definition.name} 已在运行`, durationMs: Date.now() - startedAt }
    }
    if (definition.mode === 'external') {
      // 外部服务由用户/IDE 启动，本应用只探测，绝不代劳
      await this.refreshExternal(state)
      if (statusNow() === 'running' || statusNow() === 'degraded') {
        return {
          ok: true,
          message: `${definition.name} 外部实例在线（不由本应用管理）`,
          durationMs: Date.now() - startedAt,
        }
      }
      return {
        ok: false,
        code: 'EXTERNAL_NOT_RUNNING',
        message: `${definition.name} 为外部托管模式，请先手动启动该服务，或改为 managed 模式`,
        durationMs: Date.now() - startedAt,
      }
    }
    if (!definition.installed) {
      this.setStatus(state, 'not-installed', {
        errorCode: 'not-installed',
        errorMessage: definition.installHint ?? '未安装',
      })
      return {
        ok: false,
        code: 'NOT_INSTALLED',
        message: definition.installHint ?? `${definition.name} 未安装`,
        durationMs: Date.now() - startedAt,
      }
    }
    if (!canStart(state.status)) {
      return {
        ok: false,
        code: 'INVALID_STATE',
        message: `当前状态 ${state.status} 不允许启动`,
        durationMs: Date.now() - startedAt,
      }
    }

    // 依赖必须先就绪
    for (const depId of definition.dependencies) {
      const dep = this.states.get(depId)
      if (!dep) continue
      if (dep.definition.mode === 'disabled') continue
      if (!dependencySatisfied(dep.status)) {
        return {
          ok: false,
          code: 'DEPENDENCY_NOT_READY',
          message: `依赖服务 ${dep.definition.name} 未就绪（${dep.status}）`,
          durationMs: Date.now() - startedAt,
        }
      }
    }

    // 启动前二次确认端口（防止竞态）
    const free = await isPortFree(definition.port, { host: definition.host })
    if (!free) {
      // 端口由本服务自己的进程持有（上次会话遗留 / PID 重派生）：接管为运行中，
      // 避免概览显示 port-conflict、端口页却显示「本应用占用」的不一致。
      if (await this.adoptOwnedProcess(state, true)) {
        return {
          ok: true,
          code: 'ALREADY_RUNNING',
          message: `${definition.name} 已在运行，已接管端口 ${definition.port}（PID ${state.pid}）`,
          durationMs: Date.now() - startedAt,
        }
      }

      const holders = await findPortHolders(definition.port, { ownedPids: this.getOwnedPids() })
      const owner = holders.map((h) => `${h.processName}(PID ${h.pid})`).join('、')
      this.setStatus(state, 'port-conflict', {
        errorCode: 'port-conflict',
        errorMessage: `端口 ${definition.port} 已被占用${owner ? `：${owner}` : ''}`,
      })
      return {
        ok: false,
        code: 'PORT_CONFLICT',
        message: `端口 ${definition.port} 已被占用${owner ? `：${owner}` : ''}`,
        durationMs: Date.now() - startedAt,
      }
    }

    const argsContext = {
      port: definition.port,
      host: definition.host,
      dataDir: this.dataDir,
      servicesDir: this.servicesDir,
      appRoot: this.appRoot,
      serviceId: definition.id,
    }
    const args = expandArgs(definition.args, argsContext)

    this.setStatus(state, 'starting', {
      errorCode: null,
      errorMessage: null,
      stopping: false,
    })

    let child: ChildProcess
    try {
      child = spawn(definition.command as string, args, {
        cwd: definition.cwd ?? undefined,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      })
    } catch (error) {
      this.setStatus(state, 'failed', {
        errorCode: 'SPAWN_FAILED',
        errorMessage: (error as Error).message,
      })
      return {
        ok: false,
        code: 'SPAWN_FAILED',
        message: `进程启动失败：${(error as Error).message}`,
        durationMs: Date.now() - startedAt,
      }
    }

    state.child = child
    state.pid = child.pid ?? null
    state.managedByApp = true
    state.startedAt = Date.now()
    state.restartCount = 0
    this.attachStreams(state, child)

    child.once('error', (error) => {
      this.setStatus(state, 'failed', {
        lastExitCode: null,
        errorCode: 'PROCESS_ERROR',
        errorMessage: error.message,
      })
      state.child = null
      state.pid = null
      state.managedByApp = false
    })

    child.once('exit', (code, signal) => {
      this.handleExit(state, code, signal)
    })

    const ready = await this.waitForReady(state)
    if (!ready.ok) {
      // 标记为主动停止，避免 exit 回调把它当成「崩溃」触发自动重启
      state.stopping = true
      await this.forceStop(state)
      state.stopping = false
      this.setStatus(state, 'failed', {
        errorCode: ready.code,
        errorMessage: ready.message,
      })
      return {
        ok: false,
        code: ready.code,
        message: ready.message,
        durationMs: Date.now() - startedAt,
      }
    }

    this.setStatus(state, 'running', {
      errorCode: null,
      errorMessage: null,
      lastExitCode: null,
    })
    this.startHealthTimer(state)
    this.logger.info('service-manager', 'service.started', `${definition.name} 已就绪`, {
      serviceId: id,
      pid: state.pid ?? undefined,
      port: definition.port,
    })

    return {
      ok: true,
      message: `${definition.name} 已启动`,
      durationMs: Date.now() - startedAt,
    }
  }

  private attachStreams(state: RuntimeState, child: ChildProcess): void {
    const { id } = state.definition
    state.stdoutPath = path.join(this.logDir, `${id}.stdout.log`)
    state.stderrPath = path.join(this.logDir, `${id}.stderr.log`)

    try {
      state.stdoutStream = fs.createWriteStream(state.stdoutPath, { flags: 'a' })
      state.stderrStream = fs.createWriteStream(state.stderrPath, { flags: 'a' })
    } catch (error) {
      this.logger.warn('service-manager', 'log.stream.failed', (error as Error).message, {
        serviceId: id,
      })
    }

    const pipe = (stream: NodeJS.ReadableStream | null, target: 'stdout' | 'stderr') => {
      const sink = target === 'stdout' ? state.stdoutStream : state.stderrStream
      if (!stream) return
      stream.setEncoding('utf8')
      let buffer = ''
      stream.on('data', (chunk: string) => {
        sink?.write(chunk)
        buffer += chunk
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (line.trim().length === 0) continue
          this.onLog?.({
            serviceId: id,
            stream: target,
            text: line,
            at: new Date().toISOString(),
          })
        }
      })
    }

    pipe(child.stdout, 'stdout')
    pipe(child.stderr, 'stderr')
  }

  private async waitForReady(
    state: RuntimeState
  ): Promise<{ ok: boolean; code: string; message: string }> {
    const { definition } = state
    const deadline = Date.now() + definition.startTimeoutMs
    let lastResult: HealthCheckResult | null = null

    while (Date.now() < deadline) {
      if (!state.child || state.child.exitCode !== null) {
        return {
          ok: false,
          code: 'PROCESS_EXITED',
          message: `${definition.name} 进程在就绪前退出（退出码 ${state.child?.exitCode ?? '未知'}），请查看日志`,
        }
      }
      lastResult = await this.probeDefinition(definition)
      state.health = lastResult
      state.lastHealthAt = lastResult.checkedAt
      if (lastResult.ok) return { ok: true, code: 'OK', message: '' }
      await new Promise((resolve) => setTimeout(resolve, 800))
    }

    return {
      ok: false,
      code: lastResult?.code ?? 'START_TIMEOUT',
      message: `等待 ${definition.name} 就绪超时（${definition.startTimeoutMs / 1000}s）：${
        lastResult?.detail ?? '无健康检查结果'
      }`,
    }
  }

  private handleExit(state: RuntimeState, code: number | null, signal: NodeJS.Signals | null): void {
    this.clearHealthTimer(state)
    state.stdoutStream?.end()
    state.stderrStream?.end()
    state.stdoutStream = null
    state.stderrStream = null
    state.child = null
    state.pid = null
    state.managedByApp = false
    state.startedAt = null
    state.lastExitCode = code

    // 退出事件可能比 stop() 的清理晚到：只要处于停止流程或已是停止态，就不算崩溃
    const expectedExit =
      state.stopping || state.status === 'stopping' || state.status === 'stopped'
    if (expectedExit) {
      state.stopping = false
      if (state.status !== 'stopped') {
        this.setStatus(state, 'stopped', { errorCode: null, errorMessage: null })
      }
      return
    }

    const detail = signal ? `被信号 ${signal} 终止` : `退出码 ${code}`
    this.logger.error('service-manager', 'service.crashed', `${state.definition.name} 意外退出：${detail}`, {
      serviceId: state.definition.id,
      exitCode: code ?? undefined,
    })

    const canRetry = this.autoRestart && state.restartCount < MAX_AUTO_RESTARTS
    this.setStatus(state, 'failed', {
      errorCode: 'PROCESS_EXITED',
      errorMessage: `服务意外退出（${detail}）`,
    })

    if (canRetry) {
      state.restartCount += 1
      const backoff = 1000 * 2 ** (state.restartCount - 1)
      this.logger.warn(
        'service-manager',
        'service.restart',
        `${state.definition.name} 将在 ${backoff}ms 后自动重启（第 ${state.restartCount} 次）`,
        { serviceId: state.definition.id }
      )
      setTimeout(() => {
        if (this.disposed) return
        void this.start(state.definition.id)
      }, backoff).unref?.()
    }
  }

  private async forceStop(state: RuntimeState): Promise<void> {
    const pid = state.pid
    if (pid) {
      await terminateProcessTree(pid, { graceMs: state.definition.stopTimeoutMs })
    }
    state.child?.kill()
  }

  async stop(id: ServiceId): Promise<ActionResult> {
    return this.withLock(id, () => this.doStop(id))
  }

  private async doStop(id: ServiceId): Promise<ActionResult> {
    const startedAt = Date.now()
    const state = this.states.get(id)
    if (!state) return { ok: false, code: 'UNKNOWN_SERVICE', message: `未知服务：${id}` }
    const { definition } = state

    if (definition.mode === 'external') {
      return {
        ok: false,
        code: 'EXTERNAL_SERVICE',
        message: `${definition.name} 为外部托管实例，本应用不会结束它。请在系统服务或原启动方式中停止`,
        durationMs: Date.now() - startedAt,
      }
    }
    if (!state.pid) {
      // 未安装 / 未初始化 / 已停止的服务不应因为一次 stopAll 被改写成 stopped
      const untouched: ServiceStatus[] = ['stopped', 'not-installed', 'not-initialized']
      if (!untouched.includes(state.status)) {
        this.setStatus(state, 'stopped', { errorCode: null, errorMessage: null })
      }
      return { ok: true, message: `${definition.name} 已处于停止状态`, durationMs: Date.now() - startedAt }
    }
    if (!canStop(state.status) && state.status !== 'failed') {
      return {
        ok: false,
        code: 'INVALID_STATE',
        message: `当前状态 ${state.status} 不允许停止`,
        durationMs: Date.now() - startedAt,
      }
    }

    this.setStatus(state, 'stopping', { stopping: true })
    const pid = state.pid
    const result = await terminateProcessTree(pid, { graceMs: definition.stopTimeoutMs })

    if (!result.ok) {
      state.stopping = false
      this.setStatus(state, 'failed', {
        errorCode: 'STOP_FAILED',
        errorMessage: `停止失败：${result.detail}`,
      })
      return {
        ok: false,
        code: 'STOP_FAILED',
        message: `停止失败：${result.detail}`,
        durationMs: Date.now() - startedAt,
      }
    }

    this.clearHealthTimer(state)
    state.child = null
    state.pid = null
    state.managedByApp = false
    state.startedAt = null
    state.stopping = false
    this.setStatus(state, 'stopped', { errorCode: null, errorMessage: null })
    this.logger.info('service-manager', 'service.stopped', `${definition.name} 已停止`, {
      serviceId: id,
      pid,
    })

    return {
      ok: true,
      message: `${definition.name} 已停止（${result.forced ? '强制结束' : '优雅退出'}）`,
      durationMs: Date.now() - startedAt,
    }
  }

  async restart(id: ServiceId): Promise<ActionResult> {
    return this.withLock(id, async () => {
      const stopped = await this.doStop(id)
      if (!stopped.ok && stopped.code !== 'EXTERNAL_SERVICE') return stopped
      if (stopped.code === 'EXTERNAL_SERVICE') {
        const state = this.states.get(id)
        if (state) await this.refreshExternal(state)
        return stopped
      }
      return this.doStart(id)
    })
  }

  /** 依赖图分层：同层可并行启动（方案 §4.2） */
  private computeLevels(): ServiceId[][] {
    const enabled = [...this.states.values()]
      .filter((s) => s.definition.mode !== 'disabled')
      .map((s) => s.definition.id)
    const phaseOf = (id: ServiceId): number =>
      this.states.get(id)?.definition.startPhase ?? 1
    const levels: ServiceId[][] = []
    const placed = new Set<ServiceId>()
    let guard = 0

    while (placed.size < enabled.length && guard < 20) {
      guard += 1
      const remaining = enabled.filter((id) => !placed.has(id))
      if (remaining.length === 0) break
      const phase = Math.min(...remaining.map(phaseOf))
      const level = remaining.filter((id) => {
        if (phaseOf(id) !== phase) return false
        const deps = this.states.get(id)?.definition.dependencies ?? []
        return deps.every((dep) => placed.has(dep) || !enabled.includes(dep))
      })
      if (level.length === 0) {
        // 同阶段内存在循环依赖：将本阶段剩余服务一起追加，避免静默丢弃
        const fallback = remaining.filter((id) => phaseOf(id) === phase)
        for (const id of fallback) placed.add(id)
        levels.push(fallback)
        continue
      }
      for (const id of level) placed.add(id)
      levels.push(level)
    }
    // 未成功排序的服务（存在环）追加到末尾，避免静默丢弃
    const remaining = enabled.filter((id) => !placed.has(id))
    if (remaining.length > 0) levels.push(remaining)
    return levels
  }

  async startAll(): Promise<ActionResult> {
    const failures: string[] = []
    const startedByCall: ServiceId[] = []
    const idleBefore = new Set(
      [...this.states.values()]
        .filter((state) =>
          [
            'stopped',
            'failed',
            'port-conflict',
            'not-installed',
            'unknown',
            'not-initialized',
          ].includes(state.status)
        )
        .map((state) => state.definition.id)
    )

    for (const level of this.computeLevels()) {
      const results = await Promise.allSettled(level.map((id) => this.start(id)))
      results.forEach((result, index) => {
        const id = level[index]
        if (result.status === 'rejected') {
          failures.push(`${id}: ${(result.reason as Error).message}`)
          return
        }
        if (!result.value.ok) {
          failures.push(`${this.states.get(id)?.definition.name ?? id}: ${result.value.message}`)
          return
        }
        const state = this.states.get(id)
        if (
          state &&
          state.definition.mode === 'managed' &&
          idleBefore.has(id) &&
          (state.status === 'running' || state.status === 'degraded')
        ) {
          startedByCall.push(id)
        }
      })
    }

    if (failures.length > 0) {
      const requiredFailed = [...this.states.values()].some(
        (state) =>
          state.definition.required &&
          ['failed', 'port-conflict', 'not-installed'].includes(state.status)
      )

      // 必需服务失败时回滚本次启动的服务，避免留下「半套可用」的运行时；
      // 仅可选服务失败不回滚，保持主链路可用。
      if (this.rollbackOnPartialFailure && requiredFailed && startedByCall.length > 0) {
        const rollbackFailures: string[] = []
        for (const id of [...startedByCall].reverse()) {
          try {
            const result = await this.stop(id)
            if (!result.ok) {
              rollbackFailures.push(
                `${this.states.get(id)?.definition.name ?? id}: ${result.message}`
              )
            }
          } catch (error) {
            rollbackFailures.push(`${id}: ${(error as Error).message}`)
          }
        }
        this.logger.warn(
          'service-manager',
          'startAll.rollback',
          '必需服务启动失败，已回滚本次启动的服务',
          { failures, rolledBack: startedByCall, rollbackFailures }
        )
        const rollbackDetail =
          rollbackFailures.length > 0 ? `；回滚失败：${rollbackFailures.join('、')}` : ''
        return {
          ok: false,
          code: 'PARTIAL_FAILURE_ROLLED_BACK',
          message: `${failures.join('；')}；已回滚本次启动的服务${rollbackDetail}`,
        }
      }

      return { ok: false, code: 'PARTIAL_FAILURE', message: failures.join('；') }
    }

    return { ok: true, message: '全部服务已启动' }
  }

  async stopAll(): Promise<ActionResult> {
    const failures: string[] = []
    const ids = [...this.states.values()]
      .filter((state) => state.definition.mode !== 'disabled')
      .map((state) => state.definition.id)
    const results = await Promise.allSettled(ids.map((id) => this.stop(id)))
    results.forEach((result, index) => {
      const id = ids[index]
      if (result.status === 'rejected') {
        failures.push(`${id}: ${(result.reason as Error).message}`)
        return
      }
      // 外部服务拒绝停止属于预期，不计入失败
      if (!result.value.ok && result.value.code !== 'EXTERNAL_SERVICE') {
        failures.push(`${this.states.get(id)?.definition.name ?? id}: ${result.value.message}`)
      }
    })
    if (failures.length > 0) {
      return { ok: false, code: 'PARTIAL_FAILURE', message: failures.join('；') }
    }
    return { ok: true, message: '受管理服务已停止' }
  }

  /** 应用退出时调用：并行停止所有受管理服务 */
  async dispose(): Promise<void> {
    this.disposed = true
    for (const state of this.states.values()) this.clearHealthTimer(state)
    await this.stopAll()
    // stopAll 失败时再按端口/可执行文件兜底强杀，保证退出后端口释放
    await this.forceKillRemaining()
  }

  /**
   * 退出应用时使用：不等待优雅停止、不按依赖排序，立即并行下发终止命令。
   * Windows 下额外按端口杀掉重派生的服务进程，应用本身立即退出。
   */
  terminateAllImmediately(): void {
    if (process.platform === 'win32') {
      const pids = new Set<number>(this.getOwnedPids())
      for (const state of this.states.values()) {
        if (state.pid) pids.add(state.pid)
      }
      for (const pid of pids) {
        if (pid === process.pid) continue
        this.spawnDetached('taskkill', ['/PID', String(pid), '/T', '/F'])
      }
      for (const state of this.states.values()) {
        if (state.definition.mode !== 'managed') continue
        const command =
          `for /f "tokens=5" %a in ('netstat -ano ^| findstr :${state.definition.port} ^| findstr LISTENING') ` +
          `do taskkill /PID %a /T /F`
        this.spawnDetached('cmd.exe', ['/c', command])
      }
      this.logger.info(
        'service-manager',
        'service.terminate-all',
        '退出：已并行下发全部服务终止命令',
        { pids: [...pids] }
      )
      return
    }

    for (const pid of this.getOwnedPids()) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // 忽略：下次启动仍会做残留清理
      }
    }
  }

  private spawnDetached(command: string, args: string[]): void {
    try {
      const child = spawn(command, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      })
      child.on('error', () => undefined)
      child.unref()
    } catch {
      // 忽略：启动时的残留清理会兜底
    }
  }

  /**
   * 兜底清理：只处理 managed 服务，且只匹配本应用的可执行文件路径，
   * 用于退出、以及启动时清理上次异常退出遗留的进程。
   */
  private async forceKillRemaining(): Promise<void> {
    const targets = new Map<number, ServiceId>()
    const owned = this.getOwnedPids()
    const normalize = (value: string | null): string =>
      value ? path.normalize(value).toLowerCase() : ''

    for (const state of this.states.values()) {
      const { definition } = state
      if (definition.mode !== 'managed' || !definition.executableRealPath) continue

      if (state.pid && state.pid !== process.pid) {
        targets.set(state.pid, definition.id)
      }

      const holders = await findPortHolders(definition.port, { ownedPids: owned }).catch(() => [])
      const expected = normalize(definition.executableRealPath)
      const expectedName = path.basename(definition.executableRealPath).toLowerCase()
      for (const holder of holders) {
        if (holder.pid === process.pid) continue
        // 服务进程会重派生，PID 可能变化；路径不可读时按端口上的进程名兜底
        if (
          holder.ownedByApp ||
          normalize(holder.executablePath) === expected ||
          holder.processName.toLowerCase() === expectedName
        ) {
          targets.set(holder.pid, definition.id)
        }
      }
    }

    for (const [pid, id] of targets) {
      this.logger.warn(
        'service-manager',
        'service.force-kill',
        '停止后仍有服务进程占用端口，执行强制清理',
        { serviceId: id, pid }
      )
      await terminateProcessTree(pid, { graceMs: 1500 }).catch(() => undefined)
    }
  }

  getLogPaths(id: ServiceId): { stdout: string; stderr: string } {
    return {
      stdout: path.join(this.logDir, `${id}.stdout.log`),
      stderr: path.join(this.logDir, `${id}.stderr.log`),
    }
  }

  getLevels(): ServiceId[][] {
    return this.computeLevels()
  }

  /** 排序参考：按依赖层级输出，用于 UI 展示启动顺序 */
  getOrder(): ServiceId[] {
    return this.computeLevels().flat()
  }

  getDefinition(id: ServiceId): ServiceDefinition | undefined {
    return this.states.get(id)?.definition
  }

  /**
   * 配置保存后重建服务定义。
   * 运行中的服务不被打断，其变更在下次重启服务时生效。
   */
  async reconfigure(config: ServicesConfig): Promise<void> {
    const definitions = buildDefinitions(config, {
      credentials: this.credentials,
      paths: this.definitionPaths(),
    })
    for (const definition of definitions) {
      const state = this.states.get(definition.id)
      if (!state) continue
      if (state.status === 'running' || state.status === 'degraded' || state.status === 'starting') {
        this.logger.info(
          'service-manager',
          'config.deferred',
          `${definition.name} 正在运行，配置变更将在重启后生效`,
          { serviceId: definition.id }
        )
        continue
      }
      state.definition = definition
      if (definition.mode === 'disabled') {
        this.setStatus(state, 'stopped', {
          errorCode: 'disabled',
          errorMessage: '该服务已在配置中禁用',
        })
      } else if (definition.mode === 'managed' && !definition.installed) {
        this.setStatus(state, 'not-installed', {
          errorCode: 'not-installed',
          errorMessage: definition.installHint ?? '未安装',
        })
      } else if (definition.mode === 'external') {
        await this.refreshExternal(state)
      } else if (state.status !== 'stopped' && state.status !== 'failed') {
        this.setStatus(state, 'stopped')
      }
    }
    this.emitStatus()
  }
}
