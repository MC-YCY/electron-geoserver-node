import fs from 'node:fs'
import path from 'node:path'

const releaseDir = path.resolve('release')
const removeAll = process.argv.includes('--all')

// 默认只清理构建暂存与历史残留；--all 时连同 dir 版解包目录一起清掉，只保留安装包
const targets = [
  path.join(releaseDir, 'win-unpacked'),
  path.join(releaseDir, 'win-nsis', 'win-unpacked'),
]
if (removeAll) targets.push(path.join(releaseDir, 'win-dir'))

let removed = 0
for (const target of targets) {
  if (!fs.existsSync(target)) continue
  try {
    fs.rmSync(target, { recursive: true, force: true })
    console.log(`removed ${path.relative(process.cwd(), target)}`)
    removed += 1
  } catch (error) {
    console.warn(
      `skip ${path.relative(process.cwd(), target)}: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }
}

if (removed === 0) console.log('nothing to clean')
