import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { AppModule } from './app.module'
import { ApiExceptionFilter } from './common/api-exception.filter'

/**
 * 服务端入口（由桌面壳 fork 启动，也可直接 `node dist/main.js` 调试）。
 *
 * 端口/主机一律走环境变量：壳负责分配并注入，服务自己不猜。
 */
const HOST = process.env.CORE_HOST ?? '127.0.0.1'
const PORT = Number(process.env.CORE_PORT ?? 19000)

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 10 * 1024 * 1024, trustProxy: false }),
    { logger: ['error', 'warn', 'log'] },
  )
  app.setGlobalPrefix('api/v1')
  /**
   * 渲染层与接口是不同源（dev: 5173；打包: file://，Origin 为 null）。
   * 不开 CORS 的话浏览器会直接拦掉响应 —— 表现为"服务明明起来了，页面一直转圈"。
   * 服务只监听回环，没有对外暴露面，这里放开来源是安全的。
   */
  // 注意显式放行 DELETE：@fastify/cors 默认 methods 不含 DELETE，地图页删除图层会被预检拦下
  app.enableCors({
    origin: true,
    credentials: false,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
  app.useGlobalFilters(new ApiExceptionFilter())
  app.enableShutdownHooks()

  await app.listen({ port: PORT, host: HOST })
  console.log(`[server] hello → http://${HOST}:${PORT}/api/v1/hello`)

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[server] ${signal} 收到，关闭中`)
    try {
      await app.close()
    } finally {
      process.exit(0)
    }
  }
  process.once('SIGTERM', () => void shutdown('SIGTERM'))
  process.once('SIGINT', () => void shutdown('SIGINT'))

  /**
   * 兜住"壳被强杀"：桌面壳以管道形式接我们的 stdin，壳消失时管道 EOF。
   * 不这样处理的话，Electron 崩溃/taskkill 后会留下占着 19000 的孤儿进程，
   * 下次启动直接起不来（现场表现是"莫名其妙的端口占用"）。
   *
   * 用环境变量显式开启，而不是靠 `stdin.isTTY` 判断：
   * 后台/管道方式手动启动时 stdin 同样不是 TTY（且立刻 EOF），误判成"父进程退出"会让人以为服务起不来。
   */
  if (process.env.CORE_PARENT_WATCHDOG === '1') {
    process.stdin.on('end', () => void shutdown('父进程退出(stdin EOF)'))
    process.stdin.on('close', () => void shutdown('父进程退出(stdin close)'))
    process.stdin.resume()
  }
}

void bootstrap().catch((error: unknown) => {
  console.error('[server] 启动失败', error)
  process.exit(1)
})
