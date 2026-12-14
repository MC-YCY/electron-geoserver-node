import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { join, resolve } from 'node:path'
import { AppModule } from './app.module'
import type { CoreConfig } from './common/core-config'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}

/**
 * 数据目录必须由壳显式传入：安装到 Program Files 时 `process.cwd()` 不可写，
 * 而且开发态从不同 cwd 启动时会指向不同位置。
 */
function resolveDataDir(): string {
  const fromArg = arg('data-dir') ?? process.env.CORE_DATA_DIR
  if (!fromArg) {
    // 开发态兜底（仅当不带参数手动调试时命中）
    return resolve(process.cwd(), 'userdata')
  }
  return resolve(fromArg)
}

/**
 * 迁移目录随代码分发，不在用户数据目录里。
 * 开发/构建布局：`apps/server/dist/apps/server/src` → 上四级 = `apps/server`，其下即 `drizzle/`。
 * 打包后由壳用 `--migrations <resources>/drizzle` 显式覆盖。
 */
function resolveMigrationsDir(): string {
  const fromArg = arg('migrations') ?? process.env.CORE_MIGRATIONS
  return fromArg ? resolve(fromArg) : resolve(__dirname, '../../../../drizzle')
}

async function bootstrap(): Promise<void> {
  const dataDir = resolveDataDir()
  const config: CoreConfig = {
    host: arg('host') ?? process.env.CORE_HOST ?? '127.0.0.1',
    port: Number(arg('port') ?? process.env.CORE_PORT ?? 19000),
    dataDir,
    dbPath: resolve(arg('db') ?? process.env.CORE_DB ?? join(dataDir, 'data', 'app.db')),
    migrationsDir: resolveMigrationsDir(),
    version: arg('version') ?? process.env.CORE_VERSION ?? '0.0.0-dev',
  }

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(config),
    new FastifyAdapter({ bodyLimit: 20 * 1024 * 1024, trustProxy: false }),
    { logger: ['error', 'warn', 'log'] },
  )
  app.setGlobalPrefix('api/v1')
  // 只监听回环：桌面端不需要被局域网访问，也不做鉴权
  app.enableShutdownHooks()

  await app.listen({ port: config.port, host: config.host })
  console.log(
    `[core] listening http://${config.host}:${config.port}/api/v1  dataDir=${config.dataDir}  version=${config.version}`,
  )

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[core] ${signal} 收到，开始关闭`)
    try {
      await app.close()
    } finally {
      process.exit(0)
    }
  }
  process.once('SIGTERM', () => void shutdown('SIGTERM'))
  process.once('SIGINT', () => void shutdown('SIGINT'))
}

void bootstrap().catch((err: unknown) => {
  console.error('[core] 启动失败', err)
  process.exit(1)
})
