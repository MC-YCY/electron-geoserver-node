import { defineConfig } from 'drizzle-kit'

/**
 * 迁移生成配置（只在开发/构建期用，运行时不用 CLI）。
 *
 * 产物：apps/server/drizzle/*.sql —— 随包分发，core 启动时用 `migrate()` 执行
 * （迁移文件放仓库而不是用户数据目录，升级不污染用户目录，回滚可回旧迁移集合）。
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: './drizzle/.dev.db' },
  strict: true,
  verbose: true,
})
