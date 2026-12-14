import { app, BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

/**
 * 桌面壳（模板）。
 *
 * 只做三件事：
 *   1. 拉起两个子进程：服务端（NestJS）与 GIS 引擎（geoserver-ts）
 *   2. 开窗（无边框 + 自绘标题栏），dev 走 Vite，prod 走打包内的静态文件
 *   3. 退出时按 PID 收子进程，不留孤儿进程
 *
 * 刻意不做：服务状态机、端口探测、日志落盘 —— 探活由渲染层直接 fetch 两个端口。
 */

const SERVER_PORT = Number(process.env.CORE_PORT ?? 19000)
const GIS_PORT = Number(process.env.GIS_PORT ?? 18082)
/** 开发态由 `pnpm dev` 传入；未设置时按 5173 兜底 */
const RENDERER_URL = process.env.RENDERER_URL ?? 'http://127.0.0.1:5173'

const children: ChildProcess[] = []
let mainWindow: BrowserWindow | null = null

const repoRoot = (): string => app.getAppPath()

/** dev 走仓库相对路径，打包后走 resources 下的扁平目录 */
function resolveEntry(devRelative: string, packagedRelative: string): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, packagedRelative)
    : path.join(repoRoot(), devRelative)
}

function startChild(name: string, entry: string, env: NodeJS.ProcessEnv): void {
  if (!existsSync(entry)) {
    console.warn(`[shell] ${name} 产物不存在，已跳过：${entry}`)
    return
  }
  const child = fork(entry, [], { env: { ...process.env, ...env }, stdio: 'inherit' })
  child.on('exit', (code, signal) => console.log(`[shell] ${name} 退出 code=${code} signal=${signal}`))
  child.on('error', (error) => console.error(`[shell] ${name} 启动失败`, error))
  children.push(child)
}

function startServices(): void {
  startChild('server', resolveEntry('apps/server/dist/main.js', 'server/main.js'), {
    CORE_PORT: String(SERVER_PORT),
    CORE_HOST: '127.0.0.1',
    APP_VERSION: app.getVersion(),
  })

  // geoserver-ts 默认监听 0.0.0.0，必须显式收敛到回环
  startChild('gis', resolveEntry('services/gis/server.mjs', 'gis/server.mjs'), {
    NODE_ENV: 'production',
    GEOSERVER_TS_DEMO: 'false',
    GEOSERVER_TS_DATA_DIR: path.join(app.getPath('userData'), 'gis'),
    GEOSERVER_TS__HTTP__PORT: String(GIS_PORT),
    GEOSERVER_TS__HTTP__HOST: '127.0.0.1',
  })
}

function createWindow(): void {
  const iconPath = path.join(repoRoot(), 'build/icon.png')
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    show: false,
    frame: false,
    backgroundColor: '#f4f6f9',
    title: 'SA Box',
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())

  const emitState = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('window:state-changed', { maximized: mainWindow.isMaximized() })
  }
  // 逐个注册（联合类型无法匹配 Electron 的 on() 重载）
  mainWindow.on('maximize', emitState)
  mainWindow.on('unmaximize', emitState)
  mainWindow.on('restore', emitState)

  // 外部链接走系统浏览器，禁止应用内打开未知页面
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (app.isPackaged) {
    void mainWindow.loadFile(path.join(repoRoot(), 'apps/renderer/dist/index.html'))
  } else {
    void mainWindow.loadURL(RENDERER_URL)
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function registerIpc(): void {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    platform: process.platform,
    isPackaged: app.isPackaged,
    userData: app.getPath('userData'),
    ports: { server: SERVER_PORT, gis: GIS_PORT },
  }))
  ipcMain.handle('app:open-external', (_event: IpcMainInvokeEvent, url: unknown) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false
    void shell.openExternal(url)
    return true
  })
  ipcMain.handle('window:minimize', () => mainWindow?.minimize())
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return false
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return mainWindow.isMaximized()
  })
  ipcMain.handle('window:close', () => mainWindow?.close())
  ipcMain.handle('window:state', () => ({ maximized: mainWindow?.isMaximized() ?? false }))
}

function stopServices(): void {
  for (const child of children) {
    if (child.killed || child.exitCode !== null) continue
    try {
      child.kill()
    } catch (error) {
      console.warn('[shell] 结束子进程失败', error)
    }
  }
  children.length = 0
}

/** 环境里若残留 ELECTRON_RUN_AS_NODE=1，Electron 会退化成纯 Node，`app` 为 undefined */
if (!app) {
  console.error('[shell] 检测到 ELECTRON_RUN_AS_NODE：请清除该环境变量后再启动 Electron')
  process.exit(1)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  void app.whenReady().then(() => {
    registerIpc()
    startServices()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', stopServices)
  app.on('will-quit', stopServices)
  process.on('exit', stopServices)
}
