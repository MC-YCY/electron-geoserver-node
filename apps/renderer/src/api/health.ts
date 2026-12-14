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

export interface GisHealth {
  status?: string
  version?: string
  uptimeSeconds?: number
  [key: string]: unknown
}

/**
 * GIS 探活**直连 18082**，与 core 是两个独立服务，互不代理。
 * 直连的前提是对方允许跨源：geoserver-ts 的 `http.cors` 默认 `{ enabled: true, origins: ['*'] }`。
 * 若将来换成不带 CORS 的引擎，要么在它自己那侧配 CORS，要么给渲染层加同源代理——
 * 不要退回"core 转发"，那会让两个服务在故障上互相牵连。
 */
export const probeGis = (): Promise<ProbeResult<GisHealth>> => getJson<GisHealth>(`${GIS_BASE}/health`)
