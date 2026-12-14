import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common'
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { CORE_CONFIG, type CoreConfig } from '../common/core-config'
import { schema } from './schema'

/**
 * 数据库连接 + 迁移执行。
 *
 * 关键约束（对应计划 D3）：
 * - **同步驱动**：SQLite 单写者，同步 API 天然串行，不需要应用层锁；事务里不会交错
 * - **WAL + busy_timeout**：识别任务并发写与列表查询并存时不至于 `SQLITE_BUSY`
 * - **迁移在启动时执行**：失败就抛，让 core 起不来（壳侧如实显示 failed），绝不带病运行
 * - 数据库文件路径由壳显式传入，不依赖 `process.cwd()`（安装到 Program Files 时不可写）
 */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name)
  readonly path: string
  readonly sqlite: Database.Database
  readonly db: BetterSQLite3Database<typeof schema>

  constructor(@Inject(CORE_CONFIG) config: CoreConfig) {
    this.path = config.dbPath
    mkdirSync(dirname(this.path), { recursive: true })

    this.sqlite = new Database(this.path)
    this.sqlite.pragma('journal_mode = WAL')
    this.sqlite.pragma('busy_timeout = 5000')
    this.sqlite.pragma('synchronous = NORMAL')
    this.sqlite.pragma('foreign_keys = ON')

    this.db = drizzle({ client: this.sqlite, schema })

    const started = Date.now()
    migrate(this.db, { migrationsFolder: config.migrationsDir })
    // 迁移进度以 drizzle 自己的账本为准（SQLite 的 user_version 我们没占用）
    const applied = this.sqlite
      .prepare('select count(*) as c from __drizzle_migrations')
      .get() as { c: number }
    this.logger.log(`数据库就绪 ${this.path}（迁移 ${Date.now() - started}ms, 已应用 ${applied.c} 个迁移）`)
  }

  /** 真实探测：能跑一条查询才算 ok（不靠文件存在与否猜） */
  ping(): { ok: boolean; message?: string } {
    try {
      this.sqlite.prepare('select 1 as ok').get()
      return { ok: true }
    } catch (e) {
      return { ok: false, message: (e as Error).message }
    }
  }

  /** 当前库内业务表清单（诊断用） */
  tables(): string[] {
    return this.sqlite
      .prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name")
      .all()
      .map((r) => (r as { name: string }).name)
  }

  onApplicationShutdown(): void {
    try {
      this.sqlite.close()
      this.logger.log('数据库已关闭')
    } catch (e) {
      this.logger.warn(`关闭数据库失败：${(e as Error).message}`)
    }
  }
}
