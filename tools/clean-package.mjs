#!/usr/bin/env node
/**
 * pnpm package:clean —— 删除所有打包/构建产物。
 *
 * Windows 上直接 `fs.rmSync(dir, { recursive: true })` 偶发 EPERM/EBUSY：
 *  - 目录里有只读文件（chmod 清掉只读位再删）
 *  - 文件被占用：运行中的 SA Box / 资源管理器预览 / 杀软扫描 / 某终端 cwd 在目录里
 *  - Node 默认不重试（这里带 maxRetries）
 * 所以逐个目标清理、清只读、失败重试，失败时给出可操作提示而不是整条命令直接崩。
 */
import { chmodSync, existsSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const targets = [
  'release', // electron-builder 的所有输出（win-dir / win-nsis …）
  'apps/renderer/dist',
  'apps/renderer/public/assets', // 构建/启动时从 mars3d-cesium 拷入的 Cesium 资源（会自动重拷）
  'apps/server/dist',
  'apps/desktop/dist',
]

/** 递归去掉只读属性（Windows 上只读文件会让 rmSync 报 EPERM） */
function clearReadonly(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    try {
      chmodSync(full, 0o666)
    } catch {
      /* 忽略：没权限改就先让 rmSync 去报真实错误 */
    }
    if (entry.isDirectory() && !entry.isSymbolicLink()) clearReadonly(full)
  }
}

function remove(rel) {
  const target = path.join(root, rel)
  if (!existsSync(target)) return 'absent'
  try {
    rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    return 'removed'
  } catch (error) {
    const code = error?.code
    if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw error
    // 只读属性 / 短暂占用：清只读后再试一次
    try {
      clearReadonly(target)
    } catch {
      /* 整个目录都读不了就交给下一次 rmSync 报错 */
    }
    rmSync(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 })
    return 'removed'
  }
}

let failed = 0
for (const rel of targets) {
  try {
    const result = remove(rel)
    if (result === 'removed') console.log(`[package:clean] 已删除 ${rel}`)
  } catch (error) {
    failed += 1
    console.warn(`[package:clean] 删除失败 ${rel}：${error.message}`)
    if (error.code === 'EPERM' || error.code === 'EBUSY' || error.code === 'EACCES') {
      console.warn('  多半是被占用：先关闭 SA Box、资源管理器预览/该目录窗口、以及 cd 进过这些目录的终端，再重试；')
      console.warn('  也可以直接手动删掉该目录 —— 残留不影响重新构建。')
    }
  }
}

if (failed > 0) {
  console.error(`[package:clean] ${failed} 项未能删除，其余已清理`)
  process.exitCode = 1
} else {
  console.log('[package:clean] 打包产物已清理：release/、三个 dist/、apps/renderer/public/assets')
}
