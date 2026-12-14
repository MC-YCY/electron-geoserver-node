import http from 'node:http'
import https from 'node:https'
import type { HealthCheckResult } from '@gis/shared'
import { DEFAULT_HEALTH_TIMEOUT, makeHealthResult, timeoutResult } from './result'

export interface HttpProbeOptions {
  timeoutMs?: number
  /** 允许的 HTTP 状态码；默认 2xx/3xx 视为健康，401/403 视为可达 */
  expectStatus?: number[]
}

/**
 * 第三层：HTTP API 探测。
 * 只做一次轻量 GET，绝不触发大图层渲染或耗资源查询（方案 §4.4）。
 */
export function httpProbe(
  url: string,
  options: HttpProbeOptions = {}
): Promise<HealthCheckResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT
  const startedAt = Date.now()
  const expectStatus = options.expectStatus ?? []

  return new Promise((resolve) => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      resolve(
        makeHealthResult({
          ok: false,
          reachable: false,
          level: 'api',
          latencyMs: 0,
          detail: `健康检查地址非法：${url}`,
          code: 'not-configured',
        })
      )
      return
    }

    const client = parsed.protocol === 'https:' ? https : http
    let settled = false
    const finish = (result: HealthCheckResult) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    const request = client.request(
      parsed,
      {
        method: 'GET',
        timeout: timeoutMs,
        headers: { 'User-Agent': 'GIS-Desktop-HealthCheck/1.0', Accept: '*/*' },
      },
      (response) => {
        const status = response.statusCode ?? 0
        response.resume()
        const latency = Date.now() - startedAt

        if (expectStatus.length > 0) {
          const ok = expectStatus.includes(status)
          finish(
            makeHealthResult({
              ok,
              reachable: true,
              level: 'api',
              latencyMs: latency,
              detail: `HTTP ${status}`,
              code: ok ? 'ok' : 'unexpected-response',
            })
          )
          return
        }

        if (status >= 200 && status < 400) {
          finish(
            makeHealthResult({
              ok: true,
              reachable: true,
              level: 'api',
              latencyMs: latency,
              detail: `HTTP ${status}`,
              code: 'ok',
            })
          )
        } else if (status === 401 || status === 403) {
          finish(
            makeHealthResult({
              ok: false,
              reachable: true,
              level: 'api',
              latencyMs: latency,
              detail: `HTTP ${status}：服务在线，需要认证`,
              code: 'auth-required',
            })
          )
        } else {
          finish(
            makeHealthResult({
              ok: false,
              reachable: true,
              level: 'api',
              latencyMs: latency,
              detail: `HTTP ${status}：服务在线但返回异常`,
              code: 'unexpected-response',
            })
          )
        }
      }
    )

    request.on('timeout', () => {
      request.destroy()
      finish(timeoutResult('api', timeoutMs))
    })
    request.on('error', (error: NodeJS.ErrnoException) => {
      const latency = Date.now() - startedAt
      if (error.code === 'ECONNREFUSED') {
        finish(
          makeHealthResult({
            ok: false,
            reachable: false,
            level: 'api',
            latencyMs: latency,
            detail: '端口未监听，服务未启动',
            code: 'refused',
          })
        )
        return
      }
      finish(
        makeHealthResult({
          ok: false,
          reachable: false,
          level: 'api',
          latencyMs: latency,
          detail: `请求失败：${error.code ?? error.message}`,
          code: 'unexpected-response',
        })
      )
    })

    request.end()
  })
}
