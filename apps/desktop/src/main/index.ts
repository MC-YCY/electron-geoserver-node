import { app, BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

/**
 * 桌面壳（模板）。
 *
 * 关键约定：**服务端就绪之后才放行业务页**。
 * 壳先把子进程拉起来，再轮询 `/api/v1/hello`；就绪状态通过 IPC 推给渲染层，
 * 渲染层的路由守卫据此决定进业务页还是留在启动页 —— 业务页因此不会在服务未起时发请求。
 */

const SERVER_PORT = Number(process.env.CORE_PORT ?? 19000)
const GIS_PORT = Number(process.env.GIS_PORT ?? 18082)
const RENDERER_URL = process.env.RENDERER_URL ?? 'http://127.0.0.1:5173'

/** 服务端就绪等待上限（冷启动 + 杀毒扫描，30s 足够；超时如实报失败） */
const SERVER_READY_TIMEOUT_MS = 30_000
const POLL_INTERVAL_MS = 400

type StepState = 'starting' | 'ready' | 'failed' | 'missing'

export interface BootState {
  server: StepState
  gis: StepState
  /** 给启动页看的可读说明（失败原因/当前在做什么） */
  message: string
  /** 已等待毫秒数，启动页展示进度用 */
  elapsedMs: number
}

const children: ChildProcess[] = []
let mainWindow: BrowserWindow | null = null
let bootStartedAt = Date.now()
let bootState: BootState = {
  server: 'starting',
  gis: 'starting',
  message: '正在启动服务端…',
  elapsedMs: 0,
}

const repoRoot = (): string => app.getAppPath()

function resolveEntry(devRelative: string, packagedRelative: string): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, packagedRelative)
    : path.join(repoRoot(), devRelative)
}

function updateBoot(patch: Partial<BootState>): void {
  const previous = `${bootState.server}/${bootState.gis}`
  bootState = { ...bootState, ...patch, elapsedMs: Date.now() - bootStartedAt }
  const current = `${bootState.server}/${bootState.gis}`
  // 只在状态跃迁时打日志：启动页看到的进度与主进程日志能对上，排查不用猜
  if (previous !== current) {
    console.log(`[shell] boot server=${bootState.server} gis=${bootState.gis} ${bootState.message}`)
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('boot:state-changed', bootState)
  }
}

function startChild(name: string, entry: string, env: NodeJS.ProcessEnv): ChildProcess | null {
  if (!existsSync(entry)) {
    console.warn(`[shell] ${name} 产物不存在，已跳过：${entry}`)
    return null
  }
  // stdin 给管道：壳被强杀时管道关闭，服务端据此自行退出，不会留下占着端口的孤儿进程
  // 末位 'ipc' 不能省：fork 依赖它建父子通道，否则直接抛 ERR_CHILD_PROCESS_IPC_REQUIRED
  const child = fork(entry, [], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'inherit', 'inherit', 'ipc'],
  })
  child.on('exit', (code, signal) => {
    console.log(`[shell] ${name} 退出 code=${code} signal=${signal}`)
    // 服务端意外退出：状态回落为 failed，渲染层会退回启动页而不是继续用死接口
    if (name === 'server' && bootState.server !== 'failed') {
      updateBoot({ server: 'failed', message: '服务端已退出，请重试' })
    }
  })
  child.on('error', (error) => {
    console.error(`[shell] ${name} 启动失败`, error)
    if (name === 'server') updateBoot({ server: 'failed', message: `服务端启动失败：${error.message}` })
  })
  children.push(child)
  return child
}

function startServices(): void {
  bootStartedAt = Date.now()
  updateBoot({ server: 'starting', gis: 'starting', message: '正在启动服务端…' })

  const server = startChild('server', resolveEntry('apps/server/dist/main.js', 'server/main.js'), {
    CORE_PORT: String(SERVER_PORT),
    CORE_HOST: '127.0.0.1',
    APP_VERSION: app.getVersion(),
    // core 代理 GIS 时要用同一个端口，别让两边各按默认值猜
    GIS_PORT: String(GIS_PORT),
    // 允许服务端在壳消失（stdin 管道 EOF）时自行退出，避免孤儿进程占端口
    CORE_PARENT_WATCHDOG: '1',
  })
  if (!server) updateBoot({ server: 'failed', message: '服务端产物缺失（请先 pnpm build:apps）' })

  // geoserver-ts 默认监听 0.0.0.0，必须显式收敛到回环
  const gis = startChild('gis', resolveEntry('services/gis/server.mjs', 'gis/server.mjs'), {
    NODE_ENV: 'production',
    GEOSERVER_TS_DEMO: 'false',
    GEOSERVER_TS_DATA_DIR: path.join(app.getPath('userData'), 'gis'),
    GEOSERVER_TS__HTTP__PORT: String(GIS_PORT),
    GEOSERVER_TS__HTTP__HOST: '127.0.0.1',
  })
  if (!gis) updateBoot({ gis: 'missing' })
}

async function probe(url: string, timeoutMs = 1200): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { signal: controller.signal })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 等业务接口可用。
 * 判据是**真实请求**（`/api/v1/hello`），而不是端口通 —— 端口通但 Nest 还没挂好路由时，
 * 业务页一进去仍会 404，这正是要避免的那类错误。
 */
async function waitForServer(): Promise<boolean> {
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS
  updateBoot({ server: 'starting', message: '等待服务端就绪…' })
  while (Date.now() < deadline) {
    if (await probe(`http://127.0.0.1:${SERVER_PORT}/api/v1/hello`)) {
      updateBoot({ server: 'ready', message: '服务端已就绪' })
      return true
    }
    updateBoot({ message: `等待服务端就绪（${Math.round((SERVER_READY_TIMEOUT_MS - (deadline - Date.now())) / 1000)}s）` })
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }
  updateBoot({ server: 'failed', message: `服务端 ${SERVER_READY_TIMEOUT_MS / 1000}s 内未就绪` })
  return false
}

/** GIS 就绪只影响"能不能用地图"，不阻塞业务页：后台探测，结果推给渲染层 */
function watchGis(): void {
  void (async () => {
    const deadline = Date.now() + SERVER_READY_TIMEOUT_MS
    while (Date.now() < deadline) {
      if (bootState.gis === 'missing') return
      if (await probe(`http://127.0.0.1:${GIS_PORT}/health`)) {
        updateBoot({ gis: 'ready' })
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 800))
    }
    updateBoot({ gis: 'failed' })
  })()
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
  mainWindow.on('maximize', emitState)
  mainWindow.on('unmaximize', emitState)
  mainWindow.on('restore', emitState)

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // 页面一加载完就把当前就绪状态推过去：避免启动页等下一次状态变化才更新
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow?.webContents.send('boot:state-changed', bootState)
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

  ipcMain.handle('boot:state', () => bootState)
  /** 启动页"重试"：清掉旧状态重新等（子进程还活着就只等待，不重复 fork） */
  ipcMain.handle('boot:retry', async () => {
    bootStartedAt = Date.now()
    if (children.length === 0) startServices()
    await waitForServer()
    return bootState
  })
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

if (!app) {
  console.error('[shell] 检测到 ELECTRON_RUN_AS_NODE：请清除该环境变量后再启动 Electron')
  process.exit(1)
}

if (!app.requestSingleInstanceLock()) {
  // 静默退出最难排查：明确说明是"已有实例"，而不是让人以为启动失败
  console.warn('[shell] 已有实例在运行，本次启动退出（若要重启请先关掉现有窗口）')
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
    // 先开窗（渲染层显示启动页），再等就绪；就绪后由渲染层自动进入业务页
    createWindow()
    void waitForServer()
    watchGis()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', stopServices)
  app.on('will-quit', stopServices)
  process.on('exit', stopServices)
}
