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
   */
  process.stdin.on('end', () => void shutdown('父进程退出(stdin EOF)'))
  process.stdin.on('close', () => void shutdown('父进程退出(stdin close)'))
  process.stdin.resume()
}

void bootstrap().catch((error: unknown) => {
  console.error('[server] 启动失败', error)
  process.exit(1)
})
