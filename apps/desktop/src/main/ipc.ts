import fs from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import path from 'node:path'
import { BrowserWindow, ipcMain, shell, app } from 'electron'
import type {
  ActionResult,
  AppInfo,
  ConfigSnapshot,
  DiagnosticCheck,
  DiagnosticReport,
  HealthCheckResult,
  LogQuery,
  PortHolder,
  PortProbeResult,
  ServiceId,
  ServiceRuntimeStatus,
  ServicesConfig,
} from '@gis/shared'
import { IPC, SERVICE_IDS } from '@gis/shared'
import { findPortHolders, isPortFree } from '@gis/port-manager'
import { readLogFile, type AppLogger } from '@gis/log-manager'
import { type ConfigManager } from '@gis/config-manager'
import type { ServiceManager } from '@gis/service-manager'
import type { Secrets } from './secrets'
import { bootstrapConfigPath, type AppPaths } from './paths'
import { createServiceAudit } from './audit'
import { exportDiagnosticsPackage } from './diagnostics-export'

export interface IpcContext {
  paths: AppPaths
  configManager: ConfigManager
  serviceManager: ServiceManager
  secrets: Secrets
  logger: AppLogger
  setupRequired: boolean
  getMainWindow: () => BrowserWindow | null
}

function isServiceId(value: unknown): value is ServiceId {
  return typeof value === 'string' && (SERVICE_IDS as readonly string[]).includes(value)
}

function fail(code: string, message: string): ActionResult {
  return { ok: false, code, message }
}

export function buildAppInfo(paths: AppPaths, setupRequired = false): AppInfo {
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron ?? '—',
    chromeVersion: process.versions.chrome ?? '—',
    nodeVersion: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    arch: process.arch,
    isDev: !app.isPackaged,
    isPackaged: app.isPackaged,
    userDataDir: paths.dataDir,
    logsDir: paths.logsDir,
    configPath: path.join(paths.configDir, 'services.config.json'),
    dataDirMode: paths.dataDirMode,
    setupRequired,
  }
}

/** 诊断报告中的配置副本：不含任何密码 */
function redactServiceArgs(args: string[] | undefined): string[] | undefined {
  if (!args) return undefined
  const next = [...args]
  for (let index = 0; index < next.length; index += 1) {
    const current = next[index].toLowerCase()
    if (current === '--requirepass' || current === '--password' || current === '-p') {
      if (index + 1 < next.length) next[index + 1] = '***'
    } else if (current.startsWith('--requirepass=') || current.startsWith('--password=')) {
      next[index] = `${next[index].slice(0, next[index].indexOf('=') + 1)}***`
    }
  }
  return next
}

function sanitizeSnapshot(snapshot: ConfigSnapshot): ConfigSnapshot {
  return {
    ...snapshot,
    services: {
      ...snapshot.services,
      services: Object.fromEntries(
        Object.entries(snapshot.services.services).map(([key, entry]) => [
          key,
          {
            ...entry,
            user: entry.user ? '***' : undefined,
            args: redactServiceArgs(entry.args),
          },
        ])
      ) as ServicesConfig['services'],
    },
  }
}

export function registerIpc(context: IpcContext): { dispose: () => void } {
  const { paths, configManager, serviceManager, secrets, logger, setupRequired } = context
  const audit = createServiceAudit(paths.logsDir, logger)

  const buildSnapshot = (): ConfigSnapshot => ({
    ...configManager.snapshot(),
    secretConfigured: secrets.configured(),
    secretStorageAvailable: secrets.isAvailable(),
  })

  /**
   * 判定端口占用者是否属于本应用。
   * PID 可能对不上（服务进程重派生时），因此再用「该端口期望的可执行文件」兜底比对。
   */
  const markOwnership = (port: number, holders: PortHolder[]): PortHolder[] => {
    const { pids, executableByPort } = serviceManager.getProcessHints()
    const expected = executableByPort.get(port)
    const normalize = (value: string) => path.normalize(value).toLowerCase()
    return holders.map((holder) => ({
      ...holder,
      ownedByApp:
        holder.ownedByApp ||
        pids.has(holder.pid) ||
        Boolean(expected && holder.executablePath && normalize(expected) === normalize(holder.executablePath)),
    }))
  }

  const buildDiagnostics = async (): Promise<DiagnosticReport> => {
    const services = serviceManager.getStatuses()

    // 端口探测与日志读取全部并行，否则 4 个端口串行会让诊断按钮卡住数秒
    const probePort = async (port: number, host: string): Promise<PortProbeResult> => {
      const available = await isPortFree(port)
      return {
        port,
        host,
        available,
        holders: available ? [] : markOwnership(port, await findPortHolders(port)),
        checkedAt: new Date().toISOString(),
      }
    }

    const [ports, logTails] = await Promise.all([
      Promise.all(
        services
          .filter((s) => s.port !== null)
          .map((s) => probePort(s.port as number, s.host))
      ),
      Promise.all(
        services.map(async (service) => {
          const result = await readLogFile(serviceManager.getLogPaths(service.id).stderr, {
            serviceId: service.id,
            level: 'error',
            limit: 20,
          })
          return result.exists && result.lines.length > 0
            ? { serviceId: service.id, lines: result.lines.map((l) => l.text) }
            : null
        })
      ),
    ])

    const checks: DiagnosticCheck[] = []
    let writable = true
    try {
      await fs.access(paths.dataDir, fsConstants.W_OK)
    } catch {
      writable = false
    }
    checks.push({
      name: '用户数据目录可写',
      status: writable ? 'pass' : 'fail',
      detail: paths.dataDir,
    })
    checks.push({
      name: '凭据安全存储',
      status: secrets.isAvailable() ? 'pass' : 'warn',
      detail: secrets.isAvailable() ? '已启用系统级加密存储' : '当前系统不支持安全存储',
    })

    for (const service of services) {
      if (service.mode === 'disabled') continue
      // 「未安装」不是健康失败，只是尚未部署，应按警告而非失败呈现
      const status: DiagnosticCheck['status'] =
        service.status === 'not-installed' || service.status === 'not-initialized'
          ? 'warn'
          : service.health?.ok
            ? 'pass'
            : service.health?.reachable
              ? 'warn'
              : service.status === 'running'
                ? 'pass'
                : 'fail'
      checks.push({
        name: `${service.name} 健康`,
        status,
        detail: service.health?.detail ?? `${service.status}（尚未执行健康检查）`,
      })
    }

    const logTail: DiagnosticReport['logTail'] = logTails.filter(
      (item): item is { serviceId: ServiceId; lines: string[] } => item !== null
    )

    return {
      generatedAt: new Date().toISOString(),
      app: buildAppInfo(paths, setupRequired),
      services,
      ports,
      checks,
      config: sanitizeSnapshot(buildSnapshot()),
      logTail,
    }
  }

  ipcMain.handle(IPC.appInfo, async () => {
    let required = false
    if (app.isPackaged && !process.argv.includes('--self-test')) {
      try {
        await fs.access(path.join(paths.dataDir, '.setup-complete'))
      } catch {
        required = true
      }
    }
    return buildAppInfo(paths, required)
  })

  ipcMain.handle(IPC.appCompleteSetup, async () => {
    try {
      await fs.writeFile(path.join(paths.dataDir, '.setup-complete'), new Date().toISOString(), 'utf8')
      logger.info('desktop', 'setup.completed', '首启设置已完成', { dataDir: paths.dataDir })
      return { ok: true }
    } catch (error) {
      return fail('SETUP_FAILED', (error as Error).message)
    }
  })

  ipcMain.handle(IPC.appRelaunch, () => {
    logger.info('desktop', 'app.relaunch', '用户请求重启应用')
    setTimeout(() => {
      app.relaunch()
      app.exit(0)
    }, 300)
    return { ok: true }
  })

  ipcMain.handle(IPC.appSetDataDirMode, async (_event, mode: unknown) => {
    if (mode !== 'portable' && mode !== 'installed') {
      return fail('INVALID_MODE', '未知数据目录模式')
    }
    try {
      const bootstrap = bootstrapConfigPath()
      await fs.mkdir(path.dirname(bootstrap), { recursive: true })
      await fs.writeFile(bootstrap, JSON.stringify({ dataDirMode: mode }), 'utf8')
      logger.info('desktop', 'setup.data-dir-mode', '已写入数据目录模式，准备重启', {
        mode,
        bootstrap,
      })
      setTimeout(() => {
        app.relaunch()
        app.exit(0)
      }, 300)
      return { ok: true }
    } catch (error) {
      return fail('SETUP_FAILED', (error as Error).message)
    }
  })

  ipcMain.handle(IPC.appQuit, () => {
    app.quit()
  })

  ipcMain.handle(IPC.appRevealPath, async (_event, target: unknown) => {
    const map: Record<string, string> = {
      data: paths.dataDir,
      logs: paths.logsDir,
      config: paths.configDir,
    }
    const dir = typeof target === 'string' ? map[target] : undefined
    if (!dir) return fail('INVALID_TARGET', '未知目录')
    const error = await shell.openPath(dir)
    return error ? fail('OPEN_FAILED', error) : { ok: true, data: dir }
  })

  ipcMain.handle(IPC.windowMinimize, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.handle(IPC.windowToggleMaximize, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return fail('NO_WINDOW', '窗口不存在')
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
    return { ok: true, data: { maximized: window.isMaximized(), focused: window.isFocused() } }
  })

  ipcMain.handle(IPC.windowClose, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  ipcMain.handle(IPC.windowState, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    return { maximized: window?.isMaximized() ?? false, focused: window?.isFocused() ?? false }
  })

  ipcMain.handle(IPC.servicesList, () => serviceManager.getStatuses())

  ipcMain.handle(IPC.servicesRefresh, async () => {
    logger.info('desktop', 'ipc.services.refresh', '手动刷新服务状态')
    return serviceManager.refreshAll()
  })

  ipcMain.handle(IPC.serviceGet, (_event, id: unknown) => {
    if (!isServiceId(id)) return null
    return serviceManager.getStatus(id)
  })

  ipcMain.handle(IPC.serviceStart, async (_event, id: unknown) => {
    if (!isServiceId(id)) return fail('INVALID_SERVICE', '未知服务标识')
    logger.info('desktop', 'ipc.service.start', `用户请求启动 ${id}`, { serviceId: id })
    const result = await serviceManager.start(id)
    audit('start', id, 'ui', result)
    return result
  })

  ipcMain.handle(IPC.serviceStop, async (_event, id: unknown) => {
    if (!isServiceId(id)) return fail('INVALID_SERVICE', '未知服务标识')
    logger.info('desktop', 'ipc.service.stop', `用户请求停止 ${id}`, { serviceId: id })
    const result = await serviceManager.stop(id)
    audit('stop', id, 'ui', result)
    return result
  })

  ipcMain.handle(IPC.serviceRestart, async (_event, id: unknown) => {
    if (!isServiceId(id)) return fail('INVALID_SERVICE', '未知服务标识')
    logger.info('desktop', 'ipc.service.restart', `用户请求重启 ${id}`, { serviceId: id })
    const result = await serviceManager.restart(id)
    audit('restart', id, 'ui', result)
    return result
  })

  ipcMain.handle(IPC.servicesStartAll, async () => {
    const result = await serviceManager.startAll()
    audit('startAll', null, 'ui', result)
    return result
  })

  ipcMain.handle(IPC.servicesStopAll, async () => {
    const result = await serviceManager.stopAll()
    audit('stopAll', null, 'ui', result)
    return result
  })

  ipcMain.handle(IPC.serviceHealth, async (_event, id: unknown): Promise<HealthCheckResult> => {
    if (!isServiceId(id)) {
      return {
        ok: false,
        reachable: false,
        level: 'tcp',
        latencyMs: 0,
        checkedAt: new Date().toISOString(),
        detail: '未知服务标识',
        code: 'not-configured',
      }
    }
    return serviceManager.healthCheck(id)
  })

  ipcMain.handle(IPC.logsRead, async (_event, query: unknown) => {
    const parsed = (query ?? {}) as Partial<LogQuery>
    const empty = {
      serviceId: parsed.serviceId ?? 'ruoyi',
      filePath: '',
      exists: false,
      sizeBytes: 0,
      lines: [] as { text: string; level: 'info'; at: null }[],
      totalMatched: 0,
      truncated: false,
      readAt: new Date().toISOString(),
      hint: undefined as string | undefined,
    }
    if (!isServiceId(parsed.serviceId)) return empty

    const serviceId = parsed.serviceId
    const definition = serviceManager.getDefinition(serviceId)
    const logPaths = serviceManager.getLogPaths(serviceId)
    const candidates = [logPaths.stdout, logPaths.stderr]

    for (const candidate of candidates) {
      const result = await readLogFile(candidate, { ...parsed, serviceId })
      if (result.exists && result.lines.length > 0) {
        return {
          ...result,
          serviceId,
          filePath: candidate,
          readAt: new Date().toISOString(),
          hint: undefined,
        }
      }
    }

    const first = candidates[0]
    return {
      ...(await readLogFile(first, { ...parsed, serviceId })),
      serviceId,
      filePath: first,
      readAt: new Date().toISOString(),
      hint:
        definition?.mode === 'external'
          ? '外部服务未由本应用启动，暂无捕获日志。请查看该服务自身的日志文件。'
          : '暂无日志，服务可能尚未启动过。',
    }
  })

  ipcMain.handle(IPC.portsScan, async (_event, ports: unknown) => {
    const list = Array.isArray(ports)
      ? ports.filter((p): p is number => typeof p === 'number' && Number.isInteger(p)).slice(0, 32)
      : []
    // 并行探测，避免逐个串行导致 4 个端口耗时累加
    return Promise.all(
      list.map(async (port): Promise<PortProbeResult> => {
        const available = await isPortFree(port)
        return {
          port,
          host: '127.0.0.1',
          available,
          holders: available ? [] : markOwnership(port, await findPortHolders(port)),
          checkedAt: new Date().toISOString(),
        }
      })
    )
  })

  ipcMain.handle(IPC.portsHolders, async (_event, port: unknown) => {
    if (typeof port !== 'number' || !Number.isInteger(port)) return []
    return markOwnership(port, await findPortHolders(port))
  })

  ipcMain.handle(IPC.configGet, () => buildSnapshot())

  ipcMain.handle(IPC.configSaveServices, async (_event, next: unknown) => {
    if (typeof next !== 'object' || next === null) {
      return fail('INVALID_PAYLOAD', '配置格式非法')
    }
    const result = await configManager.updateServices(next as ServicesConfig)
    if (!result.ok) {
      return {
        ok: false,
        code: 'VALIDATION_FAILED',
        message: result.issues.map((i) => `${i.path}: ${i.message}`).join('；'),
      }
    }
    logger.info('desktop', 'config.saved', '服务配置已保存')
    await serviceManager.reconfigure(configManager.getServices())
    return { ok: true, data: buildSnapshot() }
  })

  ipcMain.handle(IPC.configSetSecret, async (_event, id: unknown, password: unknown) => {
    if (!isServiceId(id)) return fail('INVALID_SERVICE', '未知服务标识')
    if (typeof password !== 'string' || password.length > 512) {
      return fail('INVALID_PAYLOAD', '密码格式非法')
    }
    try {
      secrets.set(id, password)
      logger.info('desktop', 'secret.saved', `已更新 ${id} 凭据（内容不记录）`, { serviceId: id })
      return { ok: true }
    } catch (error) {
      return fail('SECRET_STORE_FAILED', (error as Error).message)
    }
  })

  ipcMain.handle(IPC.configClearSecret, async (_event, id: unknown) => {
    if (!isServiceId(id)) return fail('INVALID_SERVICE', '未知服务标识')
    secrets.set(id, '')
    return { ok: true }
  })

  ipcMain.handle(IPC.diagnosticsBuild, () => buildDiagnostics())

  ipcMain.handle(IPC.diagnosticsExport, async () => {
    try {
      const report = await buildDiagnostics()
      const services = serviceManager.getStatuses()
      const logTargets = services.flatMap((service) => {
        const logPaths = serviceManager.getLogPaths(service.id)
        return [
          { name: `${service.id}.stdout.log`, path: logPaths.stdout, serviceId: service.id },
          { name: `${service.id}.stderr.log`, path: logPaths.stderr, serviceId: service.id },
        ]
      })
      const logs = await Promise.all(
        logTargets.map(async (target) => {
          const result = await readLogFile(target.path, {
            serviceId: target.serviceId,
            level: 'all',
            limit: 1500,
          })
          return {
            name: target.name,
            text: result.exists ? result.lines.map((line) => line.text).join('\n') : '',
          }
        })
      )
      try {
        const raw = await fs.readFile(path.join(paths.logsDir, 'desktop.log'), 'utf8')
        logs.push({ name: 'desktop.log', text: raw.split('\n').slice(-1500).join('\n') })
      } catch {
        // 桌面日志不存在时忽略
      }

      // SQLite 版不再有数据库密码，诊断包只做常规脱敏
      const secretValues = [...SERVICE_IDS]
        .map((id) => secrets.get(id))
        .filter((value): value is string => Boolean(value))

      const filePath = await exportDiagnosticsPackage({
        report,
        logs,
        secrets: secretValues,
        diagnosticsDir: paths.diagnosticsDir,
        appVersion: app.getVersion(),
        logger,
      })
      return { ok: true, data: filePath }
    } catch (error) {
      return fail('EXPORT_FAILED', (error as Error).message)
    }
  })

  return {
    dispose: () => {
      for (const channel of Object.values(IPC)) {
        if (channel.includes('changed') || channel.includes('stream')) continue
        ipcMain.removeHandler(channel)
      }
    },
  }
}

/** 状态广播：主进程探测结果推送到所有窗口 */
export function broadcastServiceStatus(services: ServiceRuntimeStatus[]): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue
    window.webContents.send(IPC.servicesStatusChanged, services)
  }
}
