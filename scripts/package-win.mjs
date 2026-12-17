#!/usr/bin/env node
/**
 * pnpm package:win:dir / pnpm package:win:nsis 的统一入口。
 *
 * 为什么不再直接跑 electron-builder：如果上一版程序是从 release/<目标>（尤其 win-unpacked）里启动过、
 * 并且还没彻底退出（比如只是最小化到托盘，或子进程残留），electron-builder 原地覆盖 win-unpacked 时
 * 会报 `EBUSY: resource busy or locked, unlink ...\resources\app.asar`，而且不重启电脑没法好。
 *
 * 构建前这里做三件事：
 *   1) 结束所有「可执行文件位于该输出目录下」的残留进程（含藏在托盘的主进程与子进程）；
 *   2) 带重试地彻底删掉旧输出目录；删不掉时给出可执行的提示，而不是等 electron-builder 抛 EBUSY；
 *   3) 再执行 pnpm build + electron-builder。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const modeArg = process.argv[2]
if (modeArg !== 'dir' && modeArg !== 'nsis') {
  console.error('用法：node scripts/package-win.mjs <dir|nsis>')
  process.exit(2)
}
const mode = modeArg
const outRel = `release/win-${mode}`
const outDir = path.join(root, outRel)

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

function run(cmd, args, cwd, { shell = false } = {}) {
  const result = spawnSync(cmd, args, { cwd, shell, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`命令失败（退出码 ${result.status}）：${cmd} ${args.join(' ')}`)
}

/** 走当前 pnpm 的 JS 入口（避免 Windows 下 .cmd 的 shell 转义问题）；不在 pnpm 环境时退回直接调用 */
function pnpm(args, cwd) {
  const execPath = process.env.npm_execpath
  if (execPath && /\.[cm]?js$/i.test(execPath)) {
    run(process.execPath, [execPath, ...args], cwd)
    return
  }
  run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', args, cwd, { shell: process.platform === 'win32' })
}

/**
 * 结束可执行文件位于 dir 下的进程（Windows）。
 * 只匹配「exe 路径在输出目录下」，不会误杀开发用的 electron（node_modules 下）或安装到其它目录的程序。
 */
function killProcessesUnder(dir) {
  if (process.platform !== 'win32') return 0
  const script = [
    '$root = [IO.Path]::GetFullPath($env:SABOX_PKG_OUT)',
    '$killed = 0',
    'Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object {',
    '  try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $killed++ } catch {}',
    '}',
    'Write-Output $killed',
  ].join('\n')
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, SABOX_PKG_OUT: dir },
    encoding: 'utf8',
  })
  const lines = (result.stdout ?? '').trim().split(/\r?\n/)
  const count = Number.parseInt(lines[lines.length - 1] ?? '0', 10)
  return Number.isFinite(count) ? count : 0
}

function removeOldOutput() {
  if (!existsSync(outDir)) return
  let lastError = null
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      rmSync(outDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      console.log(`[package] 已清理旧产物 ${outRel}`)
      return
    } catch (error) {
      lastError = error
      const killed = killProcessesUnder(outDir)
      if (killed > 0) console.log(`[package] 又结束了 ${killed} 个残留进程，重试清理（第 ${attempt} 次）…`)
      sleepSync(attempt * 400)
    }
  }
  throw lastError
}

// 1) 先清掉「从旧产物目录里跑起来的」残留进程（托盘驻留 / 异常退出留下的子进程）
const killedFirst = killProcessesUnder(outDir)
if (killedFirst > 0) {
  console.log(`[package] 发现 ${killedFirst} 个从 ${outRel} 运行的残留进程（上次未完全退出 / 最小化到托盘），已结束`)
  sleepSync(400)
}

// 2) 清旧输出目录，保证 electron-builder 从干净目录开始（不再原地覆盖 app.asar）
try {
  removeOldOutput()
} catch (error) {
  console.error(`[package] 无法清理旧产物 ${outDir}：${error.message}`)
  console.error('[package] 已尝试结束从该目录启动的进程。若仍失败，常见占用方：资源管理器预览窗口、杀毒软件扫描、')
  console.error('[package] 或其它目录里运行的旧版程序；请关闭后重跑，或手动删除该目录再试。')
  process.exit(1)
}

// 3) 编译 + 构建 + 打包
try {
  console.log('[package] pnpm build …')
  pnpm(['build'], root)
  console.log(`[package] electron-builder --win ${mode} …`)
  pnpm(['exec', 'electron-builder', '--win', mode, `--config.directories.output=${outRel}`], root)
  console.log(`[package] 完成：产物在 ${outRel}/`)
  if (mode === 'dir') console.log(`[package] 可执行文件：${outRel}/win-unpacked/SA Box.exe`)
} catch (error) {
  console.error(`[package] 打包失败：${error.message}`)
  process.exitCode = 1
}
