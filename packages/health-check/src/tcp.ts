import net from 'node:net'
import type { HealthCheckResult } from '@gis/shared'
import { DEFAULT_HEALTH_TIMEOUT, makeHealthResult, refusedResult, timeoutResult } from './result'

/** 第一层：TCP 端口连通性。只能说明「有进程在监听」，不能说明服务可用。 */
export function tcpProbe(
  host: string,
  port: number,
  timeoutMs = DEFAULT_HEALTH_TIMEOUT
): Promise<HealthCheckResult> {
  const startedAt = Date.now()
  return new Promise((resolve) => {
    const socket = new net.Socket()
    let settled = false

    const finish = (result: HealthCheckResult) => {
      if (settled) return
      settled = true
      socket.removeAllListeners()
      socket.destroy()
      resolve(result)
    }

    socket.setTimeout(timeoutMs)
    socket.once('connect', () => {
      finish(
        makeHealthResult({
          ok: true,
          reachable: true,
          level: 'tcp',
          latencyMs: Date.now() - startedAt,
          detail: `端口 ${port} 可连接`,
          code: 'ok',
        })
      )
    })
    socket.once('timeout', () => finish(timeoutResult('tcp', timeoutMs)))
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED') {
        finish(refusedResult('tcp', Date.now() - startedAt))
      } else {
        finish(
          makeHealthResult({
            ok: false,
            reachable: false,
            level: 'tcp',
            latencyMs: Date.now() - startedAt,
            detail: `端口不可达：${error.code ?? error.message}`,
            code: 'refused',
          })
        )
      }
    })
    socket.connect(port, host)
  })
}
