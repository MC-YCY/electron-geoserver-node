import path from 'node:path'
import { spawn } from 'node:child_process'
import * as esbuild from 'esbuild'
import { createServer } from 'vite'
import electronPath from 'electron'
import {
  baseOptions,
  mainEntry,
  mainOutfile,
  preloadEntry,
  preloadOutfile,
  root,
} from './esbuild-config.mjs'

const options = baseOptions(false)
const dryRun = process.argv.includes('--no-electron')

/** 开发时先构建一次主进程，随后监听增量重建并重启 Electron */
let firstBuildDone = false
let restartTimer = null
let electronProcess = null
let viteServer = null
let shuttingDown = false

function startElectron(devServerUrl) {
  if (dryRun) return
  electronProcess = spawn(electronPath, ['.'], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devServerUrl,
      GIS_DESKTOP_DEV: '1',
      ELECTRON_ENABLE_LOGGING: '1',
    },
  })
  electronProcess.on('exit', (code) => {
    electronProcess = null
    if (shuttingDown) return
    // 用户关闭了应用窗口/托盘退出 → 结束整个开发进程
    void shutdown(code ?? 0)
  })
}

function scheduleRestart(devServerUrl) {
  if (!firstBuildDone) {
    firstBuildDone = true
    return
  }
  clearTimeout(restartTimer)
  restartTimer = setTimeout(() => {
    if (shuttingDown) return
    console.log('[dev] 主进程已变更，重启 Electron…')
    if (electronProcess) {
      electronProcess.removeAllListeners('exit')
      electronProcess.kill()
      electronProcess = null
    }
    startElectron(devServerUrl)
  }, 250)
}

async function shutdown(code) {
  if (shuttingDown) return
  shuttingDown = true
  clearTimeout(restartTimer)
  if (electronProcess) {
    electronProcess.removeAllListeners('exit')
    electronProcess.kill()
    electronProcess = null
  }
  if (viteServer) await viteServer.close().catch(() => {})
  process.exit(code)
}

process.on('SIGINT', () => void shutdown(0))
process.on('SIGTERM', () => void shutdown(0))

viteServer = await createServer({
  configFile: path.join(root, 'apps/renderer/vite.config.ts'),
  mode: 'development',
})
await viteServer.listen()
const devServerUrl = viteServer.resolvedUrls?.local?.[0] ?? 'http://localhost:5173/'
console.log(`[dev] renderer: ${devServerUrl}`)

const restartPlugin = {
  name: 'gis-restart-electron',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) {
        console.error('[dev] 主进程构建失败，保持当前实例运行')
        return
      }
      scheduleRestart(devServerUrl)
    })
  },
}

const mainContext = await esbuild.context({
  ...options,
  entryPoints: [mainEntry],
  outfile: mainOutfile,
  plugins: [restartPlugin],
})
const preloadContext = await esbuild.context({
  ...options,
  entryPoints: [preloadEntry],
  outfile: preloadOutfile,
})

await mainContext.rebuild()
await preloadContext.rebuild()
await mainContext.watch()
await preloadContext.watch()

startElectron(devServerUrl)
