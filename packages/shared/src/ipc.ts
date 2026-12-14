import type {
  ActionResult,
  AppInfo,
  ConfigSnapshot,
  DiagnosticReport,
  HealthCheckResult,
  LogPage,
  LogQuery,
  PortHolder,
  PortProbeResult,
  ServiceId,
  ServiceLogEvent,
  ServiceRuntimeStatus,
  WindowState,
} from './types'

/**
 * IPC 通道白名单（方案 §10.4）。
 * 渲染层只能调用这里声明的通道，主进程对入参做二次校验。
 */
export const IPC = {
  appInfo: 'app:info',
  appQuit: 'app:quit',
  appRevealPath: 'app:reveal-path',
  appNavigate: 'app:navigate',
  appCompleteSetup: 'app:complete-setup',
  appSetDataDirMode: 'app:set-data-dir-mode',
  appRelaunch: 'app:relaunch',
  appCloseRequested: 'app:close-requested',
  appCloseAction: 'app:close-action',

  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowState: 'window:state',
  windowStateChanged: 'window:state-changed',

  servicesList: 'services:list',
  servicesRefresh: 'services:refresh',
  serviceGet: 'services:get',
  serviceStart: 'services:start',
  serviceStop: 'services:stop',
  serviceRestart: 'services:restart',
  servicesStartAll: 'services:start-all',
  servicesStopAll: 'services:stop-all',
  serviceHealth: 'services:health',
  servicesStatusChanged: 'services:status-changed',
  serviceLogStream: 'services:log-stream',

  logsRead: 'logs:read',

  portsScan: 'ports:scan',
  portsHolders: 'ports:holders',

  configGet: 'config:get',
  configSaveServices: 'config:save-services',
  configSetSecret: 'config:set-secret',
  configClearSecret: 'config:clear-secret',

  diagnosticsBuild: 'diagnostics:build',
  diagnosticsExport: 'diagnostics:export',
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

/**
 * Preload 通过 contextBridge 暴露给渲染层的唯一入口。
 * 渲染层拿不到 ipcRenderer、require、fs 或任意命令执行能力。
 */
export interface DesktopApi {
  app: {
    getInfo(): Promise<AppInfo>
    quit(): Promise<void>
    revealPath(target: 'data' | 'logs' | 'config'): Promise<ActionResult<string>>
    /** 完成首启设置向导，写入标记，后续启动不再显示 */
    completeSetup(): Promise<ActionResult>
    /** 切换数据目录模式；写入引导配置并重启应用 */
    setDataDirMode(mode: 'portable' | 'installed'): Promise<ActionResult>
    /** 重启应用（首启向导保存端口后让新配置生效） */
    relaunch(): Promise<ActionResult>
    /** 主进程请求渲染层展示自定义关闭确认框 */
    onCloseRequested(listener: () => void): () => void
    /** 关闭确认结果：tray 最小化到托盘，quit 退出应用，cancel 取消 */
    closeAction(action: 'tray' | 'quit' | 'cancel'): Promise<ActionResult>
    /** 托盘等主进程入口触发页面跳转 */
    onNavigate(listener: (route: string) => void): () => void
  }
  window: {
    minimize(): Promise<void>
    toggleMaximize(): Promise<ActionResult<WindowState>>
    close(): Promise<void>
    getState(): Promise<WindowState>
    onStateChange(listener: (state: WindowState) => void): () => void
  }
  services: {
    list(): Promise<ServiceRuntimeStatus[]>
    /** 重新探测外部服务，返回最新状态 */
    refresh(): Promise<ServiceRuntimeStatus[]>
    get(id: ServiceId): Promise<ServiceRuntimeStatus | null>
    start(id: ServiceId): Promise<ActionResult>
    stop(id: ServiceId): Promise<ActionResult>
    restart(id: ServiceId): Promise<ActionResult>
    startAll(): Promise<ActionResult>
    stopAll(): Promise<ActionResult>
    healthCheck(id: ServiceId): Promise<HealthCheckResult>
    onStatusChange(listener: (services: ServiceRuntimeStatus[]) => void): () => void
    onLog(listener: (event: ServiceLogEvent) => void): () => void
  }
  logs: {
    read(query: LogQuery): Promise<LogPage>
  }
  ports: {
    scan(ports: number[]): Promise<PortProbeResult[]>
    holders(port: number): Promise<PortHolder[]>
  }
  config: {
    get(): Promise<ConfigSnapshot>
    saveServices(next: ConfigSnapshot['services']): Promise<ActionResult<ConfigSnapshot>>
    /** 密码只单向写入主进程安全存储，永不回传 */
    setSecret(id: ServiceId, password: string): Promise<ActionResult>
    clearSecret(id: ServiceId): Promise<ActionResult>
  }
  diagnostics: {
    build(): Promise<DiagnosticReport>
    export(): Promise<ActionResult<string>>
  }
}
