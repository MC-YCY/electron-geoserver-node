import type { OverallStatus, ServiceRuntimeStatus, ServiceStatus } from './types'

export * from './types'
export * from './ipc'

/** 状态 → 中文标签。颜色不是唯一信息载体（方案 §7.6）。 */
export const STATUS_LABEL: Record<ServiceStatus, string> = {
  'not-installed': '未安装',
  'not-initialized': '未初始化',
  stopped: '已停止',
  checking: '检查中',
  starting: '启动中',
  running: '运行中',
  degraded: '降级',
  stopping: '停止中',
  failed: '失败',
  'port-conflict': '端口冲突',
  unknown: '未知',
}

/** 状态 → 视觉语义。仅用于配色映射，界面同时展示文字与图标。 */
export const STATUS_TONE: Record<
  ServiceStatus,
  'success' | 'warning' | 'danger' | 'info' | 'muted'
> = {
  'not-installed': 'muted',
  'not-initialized': 'warning',
  stopped: 'muted',
  checking: 'info',
  starting: 'info',
  running: 'success',
  degraded: 'warning',
  stopping: 'info',
  failed: 'danger',
  'port-conflict': 'danger',
  unknown: 'muted',
}

export function isBusyStatus(status: ServiceStatus): boolean {
  return status === 'starting' || status === 'stopping' || status === 'checking'
}

export function isHealthy(status: ServiceStatus): boolean {
  return status === 'running'
}

/** 汇总整体状态：任一必需服务失败 → down；存在非运行 → degraded */
export function computeOverallStatus(services: ServiceRuntimeStatus[]): OverallStatus {
  if (services.length === 0) return 'unknown'
  const enabled = services.filter((s) => s.mode !== 'disabled')
  if (enabled.length === 0) return 'unknown'

  if (enabled.some((s) => isBusyStatus(s.status))) return 'starting'
  if (enabled.some((s) => s.status === 'failed' || s.status === 'port-conflict')) {
    return enabled.some((s) => s.required && s.status !== 'running') ? 'down' : 'degraded'
  }
  const runningCount = enabled.filter((s) => isHealthy(s.status)).length
  if (runningCount === 0) return 'down'
  if (runningCount < enabled.length) return 'degraded'
  return 'ok'
}

export const OVERALL_LABEL: Record<OverallStatus, string> = {
  ok: '全部服务正常',
  degraded: '部分服务异常',
  down: '服务未就绪',
  starting: '服务启动中',
  unknown: '状态未知',
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds < 0) return '—'
  if (seconds < 60) return `${Math.floor(seconds)} 秒`
  const m = Math.floor(seconds / 60)
  if (m < 60) return `${m} 分 ${Math.floor(seconds % 60)} 秒`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时 ${m % 60} 分`
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`
}
