#!/usr/bin/env node
/**
 * pnpm clean:release —— 删除 release 目录（默认整个 release/，可传参只删其中某个子目录）。
 *
 * 和打包脚本一样带“强制”能力：如果目录被占用（从 release 里启动过 SA Box 还没退出 / 托盘驻留 /
 * 残留子进程），会先结束「可执行文件位于该目录下」的进程，再重试删除；
 * 只按 exe 路径匹配，不会误杀 pnpm dev 的 electron 或安装到其它目录的程序。
 *
 * 用法：
 *   pnpm clean:release                 # 删除整个 release/
 *   pnpm clean:release release/win-dir # 只删 release 下的某个子目录（调试用）
 */
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const targetArg = process.argv[2] ?? 'release'
// 只允许删仓库根目录下 release 本身或它的子目录，防止误删别处
const targetDir = path.resolve(root, targetArg)
const releaseDir = path.resolve(root, 'release')
if (targetDir !== releaseDir && !targetDir.startsWith(releaseDir + path.sep)) {
  console.error(`[clean:release] 只能删除 release/ 或其子目录，拒绝：${targetArg}`)
  process.exit(2)
}
const relLabel = path.relative(root, targetDir).replace(/\\/g, '/') || 'release'

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** 结束所有可执行文件位于 dir 下的进程（Windows）；返回结束的数量 */
function killProcessesUnder(dir) {
  if (process.platform !== 'win32') return 0
  const script = [
    '$root = [IO.Path]::GetFullPath($env:SABOX_CLEAN_ROOT)',
    '$killed = 0',
    'Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object {',
    '  try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $killed++ } catch {}',
    '}',
    'Write-Output $killed',
  ].join('\n')
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, SABOX_CLEAN_ROOT: dir },
    encoding: 'utf8',
  })
  const lines = (result.stdout ?? '').trim().split(/\r?\n/)
  const count = Number.parseInt(lines[lines.length - 1] ?? '0', 10)
  return Number.isFinite(count) ? count : 0
}

if (!existsSync(targetDir)) {
  console.log(`[clean:release] ${relLabel} 不存在，无需清理`)
  process.exit(0)
}

let totalKilled = 0
const killRound = (label) => {
  const killed = killProcessesUnder(targetDir)
  if (killed > 0) {
    totalKilled += killed
    console.log(`[clean:release] ${label}：结束 ${killed} 个从 ${relLabel} 运行的进程（未完全退出 / 最小化到托盘）`)
    sleepSync(400)
  }
}

killRound('检查残留进程')

let lastError = null
for (let attempt = 1; attempt <= 4; attempt += 1) {
  try {
    rmSync(targetDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    const suffix = totalKilled > 0 ? `（共结束 ${totalKilled} 个占用进程）` : ''
    console.log(`[clean:release] 已删除 ${relLabel}/${suffix}`)
    process.exit(0)
  } catch (error) {
    lastError = error
    if (attempt < 4) {
      killRound(`第 ${attempt} 次删除失败，再查一次占用进程`)
      sleepSync(attempt * 400)
    }
  }
}

console.error(`[clean:release] 无法删除 ${targetDir}：${lastError?.message ?? lastError}`)
console.error('[clean:release] 已尝试结束从该目录运行的进程。仍失败时常见占用方：资源管理器预览/打开着其中的文件、')
console.error('[clean:release] 杀毒软件扫描、或其它进程持有文件句柄；关闭后重跑即可。')
process.exit(1)
