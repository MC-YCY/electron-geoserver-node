/**
 * GIS 子进程的「看门狗」启动器：壳 → 本 runner → geoserver-ts 的 server.mjs。
 *
 * 为什么要多这一层：geoserver-ts 自身不监听父进程退出，壳被强杀 / 崩溃时它会变成孤儿进程，
 * 一直占着 18082 端口和安装目录里的文件（打包时 unlink 报 EBUSY 的原因之一）。
 * runner 监听来自壳的 stdin 管道与 IPC 通道：壳一消失就把 GIS 结束掉、自己再退出。
 *
 * 用法（由桌面壳 fork 拉起）：node gis-runner.js <server.mjs 的绝对路径>
 */
import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'

const entry = process.argv[2]
if (!entry) {
  console.error('[gis-runner] 缺少参数：server.mjs 路径')
  process.exit(2)
}

const child: ChildProcess = spawn(process.execPath, [entry], {
  // cwd 必须是 GIS 产物自己的目录：管理界面的 dist/web 按 cwd 解析
  cwd: path.dirname(entry),
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: ['ignore', 'inherit', 'inherit'],
})

let stopping = false
function shutdown(): void {
  if (stopping) return
  stopping = true
  try {
    child.kill()
  } catch {
    // 已经退出
  }
  // 给子进程一点收尾时间再退出；即便没杀干净，壳退出时的 taskkill /T 也会兜住
  setTimeout(() => process.exit(0), 120)
}

// 壳消失的几种信号：
// - 正常退出：IPC 通道断开（disconnect）
// - 被强杀 / 崩溃：fork 时给的 stdin 管道 EOF（end / close）
process.on('disconnect', shutdown)
process.stdin.on('end', shutdown)
process.stdin.on('close', shutdown)
process.stdin.resume()
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

child.on('exit', (code, signal) => {
  if (stopping) return
  // 把 GIS 的真实退出码透传给壳，壳据此把 gis 标成 failed
  process.exit(code ?? (signal ? 1 : 0))
})
child.on('error', (error) => {
  console.error('[gis-runner] 启动 GIS 失败：', error)
  process.exit(1)
})
