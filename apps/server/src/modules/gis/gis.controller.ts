import { Controller, Get } from '@nestjs/common'

/**
 * GIS 引擎的**服务端聚合**入口。
 *
 * 为什么不让渲染层直接打 18082：那是跨源请求，而 geoserver-ts 是第三方产物，
 * 我们不能保证它带 CORS 头；一旦不带，浏览器会拦掉响应，表现为"GIS 明明起来了却显示不可用"。
 * 由 core 代理后，渲染层只跟一个源打交道（也顺带挡住 file:// 下的 Origin: null 问题）。
 */
const GIS_PORT = Number(process.env.GIS_PORT ?? 18082)
const GIS_BASE = `http://127.0.0.1:${GIS_PORT}`

@Controller('gis')
export class GisController {
  @Get('health')
  async health(): Promise<{ reachable: boolean; status: number | null; ms: number; body: unknown }> {
    const started = Date.now()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2000)
    try {
      const response = await fetch(`${GIS_BASE}/health`, { signal: controller.signal })
      const text = await response.text()
      let body: unknown = text
      try {
        body = JSON.parse(text)
      } catch {
        /* 非 JSON 就原样返回，便于排查 */
      }
      return { reachable: response.ok, status: response.status, ms: Date.now() - started, body }
    } catch (error) {
      const aborted = (error as Error).name === 'AbortError'
      return {
        reachable: false,
        status: null,
        ms: Date.now() - started,
        body: aborted ? '探测超时（2000ms）' : (error as Error).message,
      }
    } finally {
      clearTimeout(timer)
    }
  }
}
