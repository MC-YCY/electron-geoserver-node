/** 探活：渲染层直接打两个本地端口，不经 IPC —— 谁没起来就红谁 */
export type ProbeState = 'checking' | 'ok' | 'fail'

export interface ProbeResult<T = unknown> {
  state: ProbeState
  /** 原始响应（用于展开查看，模板保留这个能力方便排查） */
  body?: T
  message?: string
  ms?: number
}

export const SERVER_BASE = 'http://127.0.0.1:19000'
export const GIS_BASE = 'http://127.0.0.1:18082'

export interface HelloPayload {
  message: string
  version: string
  time: string
}

/** 带超时的 GET JSON：端口没监听时 fetch 会立刻 reject，超时兜住"连上了但不应答" */
async function getJson<T>(url: string, timeoutMs = 3000): Promise<ProbeResult<T>> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const started = performance.now()
  try {
    const response = await fetch(url, { signal: controller.signal })
    const ms = Math.round(performance.now() - started)
    if (!response.ok) {
      return { state: 'fail', message: `HTTP ${response.status}`, ms }
    }
    return { state: 'ok', body: (await response.json()) as T, ms }
  } catch (error) {
    const ms = Math.round(performance.now() - started)
    const aborted = (error as Error).name === 'AbortError'
    return { state: 'fail', message: aborted ? `超时（${timeoutMs}ms）` : '连接失败', ms }
  } finally {
    clearTimeout(timer)
  }
}

export const probeServer = (): Promise<ProbeResult<HelloPayload>> =>
  getJson<HelloPayload>(`${SERVER_BASE}/api/v1/hello`)

/** core 代理返回的形态：`{ reachable, status, ms, body }` */
export interface GisProbe {
  reachable: boolean
  status: number | null
  ms: number
  body: unknown
}

/**
 * GIS 探活走 core 代理（`/api/v1/gis/health`），**不直接打 18082**：
 * 第三方产物不保证带 CORS 头，跨源会被浏览器拦掉，表现成"服务起来了却显示不可用"。
 */
export const probeGis = async (): Promise<ProbeResult<GisProbe>> => {
  const result = await getJson<GisProbe>(`${SERVER_BASE}/api/v1/gis/health`)
  if (result.state === 'ok' && result.body && !result.body.reachable) {
    return { ...result, state: 'fail', message: `GIS 未响应（${result.body.ms}ms）` }
  }
  return result
}
