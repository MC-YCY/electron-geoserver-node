/**
 * core 进程构建：tsc 直出 CJS。
 *
 * 为什么不用 esbuild 打包（试过，放弃）：
 *   1. NestJS 依赖注入需要 `emitDecoratorMetadata` 生成的 `design:paramtypes`，
 *      esbuild 不支持该选项 —— 只能先用 tsc 生成，再用 esbuild 打第二遍；
 *   2. 但第二遍（把 tsc 的 CJS 产物再 bundle 成单文件）会在 `@Module({imports:[X]})`
 *      处拿到 undefined：esbuild 对 CJS 依赖图的求值顺序与 Node 的 require 缓存语义不一致，
 *      带循环引用的模块树（Nest 的模块/提供者是典型）会踩到。
 *
 * 结论：core 用 tsc 直出，运行时依赖 node_modules（Nest 全家桶是纯 JS，体积可控），
 * 打包阶段由 electron-builder 收 node_modules 即可。详见 docs/node-rewrite-plan.md D10。
 */
import { execFileSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { root } from './esbuild-config.mjs'

const serverDir = path.join(root, 'apps/server')

await rm(path.join(serverDir, 'dist'), { recursive: true, force: true })

console.log('[build:core] tsc 编译（含装饰器元数据）')
execFileSync(
  process.execPath,
  [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(serverDir, 'tsconfig.json')],
  { cwd: root, stdio: 'inherit' },
)

console.log('[build:core] done → apps/server/dist/apps/server/src/main.js')
