import { desktopAvailable, getDesktop } from './desktop'
import { SERVER_BASE } from './health'

/**
 * 运行时就绪判定。
 *
 * 判断依据是**真实业务接口**（`/api/v1/hello`），不是"端口通"：
 * 端口已在监听但 Nest 路由尚未挂好时，业务页一进去就会 404 —— 这类错误必须挡在门口。
 */

async function probeOnce(timeoutMs: number): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${SERVER_BASE}/api/v1/hello`, { signal: controller.signal })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** 轮询直到业务接口可用，或超时。路由守卫与启动页都用它兜底（不只信壳的状态推送）。 */
export async function ensureServerReady(totalMs = 20_000, intervalMs = 400): Promise<boolean> {
  const deadline = Date.now() + totalMs
  for (;;) {
    if (await probeOnce(Math.min(1500, Math.max(300, deadline - Date.now())))) return true
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
}

/** 壳里"重试"：让主进程重新等待服务端（子进程未起时会重新拉起） */
export async function retryBoot(): Promise<void> {
  if (!desktopAvailable) return
  await getDesktop().boot.retry()
}
