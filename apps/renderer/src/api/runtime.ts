import { desktopAvailable, getDesktop } from './desktop'
import { GIS_BASE, SERVER_BASE } from './health'

/**
 * 运行时就绪判定：**两个服务都可用**才放行。
 *
 * 判断依据是真实接口（服务端 `/api/v1/hello`、GIS `/health`），不是"端口通"：
 * 端口在监听但路由尚未挂好时，业务页一进去就会 404 —— 这类错误必须挡在门口。
 * 两个服务各自独立探测，路由守卫与启动页共用同一套判定。
 */

export interface ServiceSnapshot {
  server: boolean
  gis: boolean
}

async function probeOnce(url: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { signal: controller.signal })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** 并发探测一次两个服务 */
export async function probeAll(timeoutMs = 1200): Promise<ServiceSnapshot> {
  const [server, gis] = await Promise.all([
    probeOnce(`${SERVER_BASE}/api/v1/hello`, timeoutMs),
    probeOnce(`${GIS_BASE}/health`, timeoutMs),
  ])
  return { server, gis }
}

export interface WaitAllReadyOptions {
  totalMs?: number
  intervalMs?: number
  /** 每次探测后回调快照（启动页据此点亮每一步） */
  onTick?: (snapshot: ServiceSnapshot) => void
  /** 返回 true 提前结束：例如产物缺失，再等也不会就绪 */
  abort?: () => boolean
}

/** 轮询直到两个服务都可用，或超时 / 被 abort。路由守卫与启动页共用。 */
export async function waitAllReady(options: WaitAllReadyOptions = {}): Promise<boolean> {
  const { totalMs = 90_000, intervalMs = 400, onTick, abort } = options
  const deadline = Date.now() + totalMs
  for (;;) {
    if (abort?.()) return false
    const snapshot = await probeAll(Math.min(1500, Math.max(300, deadline - Date.now())))
    onTick?.(snapshot)
    if (snapshot.server && snapshot.gis) return true
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
}

/** 壳里"重试"：让主进程重新等待服务端（子进程未起时会重新拉起） */
export async function retryBoot(): Promise<void> {
  if (!desktopAvailable) return
  await getDesktop().boot.retry()
}
