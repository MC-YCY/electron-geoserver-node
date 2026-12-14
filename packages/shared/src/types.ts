/**
 * 服务标识。新增服务必须先在此登记，再补 ServiceDefinition 与配置项。
 * 数据库已改为 SQLite、缓存改为进程内实现，不再有 mysql / redis 服务。
 */
export type ServiceId = 'ruoyi' | 'geoserver'

export const SERVICE_IDS: readonly ServiceId[] = ['ruoyi', 'geoserver']

/** managed：由本应用拉起与停止；external：只探测接管，绝不结束；disabled：不启用 */
export type ServiceRunMode = 'managed' | 'external' | 'disabled'

/**
 * 服务状态机（方案 §4.1）。
 * 任何状态变更都必须来自主进程的真实探测结果，禁止渲染层伪造。
 */
export type ServiceStatus =
  | 'not-installed'
  | 'not-initialized'
  | 'stopped'
  | 'checking'
  | 'starting'
  | 'running'
  | 'degraded'
  | 'stopping'
  | 'failed'
  | 'port-conflict'
  | 'unknown'

export const TERMINAL_STATUSES: readonly ServiceStatus[] = ['stopped', 'failed', 'not-installed']

export type HealthLevel = 'tcp' | 'protocol' | 'api'

export interface HealthCheckResult {
  ok: boolean
  /** 协议层是否可达。可达但 ok=false 表示「服务在线但不可用」，对应 degraded */
  reachable: boolean
  level: HealthLevel
  latencyMs: number
  checkedAt: string
  /** 面向用户的一句话结论，例如「MySQL 协议握手成功，但账号凭据未配置」 */
  detail: string
  /** 机器可读结果码：OK / AUTH_REQUIRED / REFUSED / TIMEOUT / BAD_GATEWAY 等 */
  code: HealthCheckCode
}

export type HealthCheckCode =
  | 'ok'
  | 'auth-required'
  | 'auth-failed'
  | 'refused'
  | 'timeout'
  | 'unexpected-response'
  | 'not-configured'
  | 'skipped'

export interface ServiceRuntimeStatus {
  id: ServiceId
  name: string
  description: string
  mode: ServiceRunMode
  required: boolean
  status: ServiceStatus
  host: string
  port: number | null
  pid: number | null
  /** 是否由本应用启动并持有进程句柄 */
  managedByApp: boolean
  startedAt: string | null
  uptimeSeconds: number | null
  lastHealthAt: string | null
  lastExitCode: number | null
  errorCode: string | null
  errorMessage: string | null
  version: string | null
  dependencies: ServiceId[]
  health: HealthCheckResult | null
  /** 供 UI 展示的可执行文件路径（已脱敏，无 env） */
  executablePath: string | null
  installed: boolean
  updatedAt: string
}

export interface ServiceStatusSnapshot {
  services: ServiceRuntimeStatus[]
  overall: OverallStatus
  updatedAt: string
}

export type OverallStatus = 'ok' | 'degraded' | 'down' | 'starting' | 'unknown'

export interface ServiceLogEvent {
  serviceId: ServiceId
  stream: 'stdout' | 'stderr'
  text: string
  at: string
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** 桌面主进程结构化日志事件（方案 §8.2） */
export interface AppLogEvent {
  timestamp: string
  level: LogLevel
  source: 'desktop' | 'service-manager' | ServiceId
  event: string
  message: string
  serviceId?: ServiceId
  pid?: number
  port?: number
  details?: Record<string, unknown>
}

export interface LogLine {
  /** 原始行文本 */
  text: string
  level: LogLevel
  at: string | null
}

export interface LogQuery {
  serviceId: ServiceId
  level?: LogLevel | 'all'
  keyword?: string
  /** 读取文件末尾的最大字节数，默认 256KB，避免大文件全量载入 */
  tailBytes?: number
  limit?: number
}

export interface LogPage {
  serviceId: ServiceId
  filePath: string
  exists: boolean
  sizeBytes: number
  lines: LogLine[]
  totalMatched: number
  truncated: boolean
  readAt: string
}

export interface PortHolder {
  pid: number
  processName: string
  executablePath: string | null
  /** 该 PID 是否属于本应用启动的服务 */
  ownedByApp: boolean
}

export interface PortProbeResult {
  port: number
  host: string
  available: boolean
  holders: PortHolder[]
  checkedAt: string
}

export interface PortScanSummary {
  results: PortProbeResult[]
  checkedAt: string
}

export interface ActionResult<T = void> {
  ok: boolean
  data?: T
  code?: string
  message?: string
  /** 操作耗时，便于 UI 展示「已用 1.2s」 */
  durationMs?: number
}

export interface AppInfo {
  appVersion: string
  electronVersion: string
  chromeVersion: string
  nodeVersion: string
  platform: string
  arch: string
  isDev: boolean
  isPackaged: boolean
  userDataDir: string
  logsDir: string
  configPath: string
  /** 绿色版：程序目录旁 userdata；安装版：系统用户目录 */
  dataDirMode: 'portable' | 'installed'
  /** 首次启动尚未完成设置向导（仅打包环境） */
  setupRequired: boolean
}

export interface WindowState {
  maximized: boolean
  focused: boolean
}

export interface ServiceConfigEntry {
  enabled: boolean
  mode: ServiceRunMode
  host: string
  port: number
  /** managed 模式下的可执行文件绝对路径；也可以是 .jar（此时用 javaPath 运行） */
  executable?: string
  /** executable 为 .jar 时使用的 java 可执行文件（随包私有 JRE） */
  javaPath?: string
  /** managed 模式下的启动参数，按数组传递，禁止拼接 shell 字符串 */
  args?: string[]
  /** managed 模式下的工作目录 */
  cwd?: string
  /** 健康检查路径（HTTP 类服务） */
  healthPath?: string
  /** 数据库类服务的用户名 */
  user?: string
  /** 数据目录（相对用户数据目录或绝对路径） */
  dataDir?: string
}

export interface ServicesConfig {
  schemaVersion: number
  services: Record<ServiceId, ServiceConfigEntry>
}

export interface AppConfig {
  schemaVersion: number
  window: {
    width: number
    height: number
    x?: number
    y?: number
    maximized: boolean
  }
  behavior: {
    /** close：点击关闭按钮的行为 */
    onClose: 'tray' | 'quit'
    startServicesOnLaunch: boolean
    autoRestartOnCrash: boolean
  }
  appearance: {
    theme: 'light' | 'dark'
  }
  dataDir: string | null
}

export interface ConfigSnapshot {
  app: AppConfig
  services: ServicesConfig
  configPath: string
  servicesConfigPath: string
  dataDir: string
  /** 是否已通过安全存储配置了密码（不返回密码本身） */
  secretConfigured?: Partial<Record<ServiceId, boolean>>
  secretStorageAvailable?: boolean
}

export interface DiagnosticCheck {
  name: string
  status: 'pass' | 'warn' | 'fail'
  detail: string
}

export interface DiagnosticReport {
  generatedAt: string
  app: AppInfo
  services: ServiceRuntimeStatus[]
  ports: PortProbeResult[]
  checks: DiagnosticCheck[]
  /** 脱敏后的配置副本 */
  config: unknown
  logTail: { serviceId: ServiceId; lines: string[] }[]
}
