import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
  type IpcMainInvokeEvent,
} from 'electron'
import { connect } from 'node:net'
import { fork, spawnSync, type ChildProcess } from 'node:child_process'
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
let gisChild: ChildProcess | null = null
let gisWatching = false
let tray: Tray | null = null
/** 区分"关闭窗口"（收进托盘）与"退出程序"：只有后者允许真正销毁窗口 */
let isQuitting = false
let bootStartedAt = Date.now()
let bootState: BootState = {
  server: 'starting',
  gis: 'starting',
  message: '正在启动服务端…',
  elapsedMs: 0,
}

const repoRoot = (): string => app.getAppPath()

/**
 * 服务端与渲染层都在 asar 内（`app.getAppPath()` 打包后就是 `resources/app.asar`）。
 * 服务端必须留在 asar 里：它 require 的 fastify/@nestjs 依赖也打进了 asar，
 * 一旦挪到 resources 下，模块解析就找不到这些依赖。
 */
function serverEntry(): string {
  return path.join(repoRoot(), 'apps/server/dist/main.js')
}

/** GIS 自带 node_modules 与原生 .node（sharp），必须放在 asar 外，用 resources 下的副本 */
function gisEntry(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'gis/server.mjs')
    : path.join(repoRoot(), 'services/gis/server.mjs')
}

/** 图标：dev 读仓库 build/，打包后读 extraResources 里的 icon.png（asar 内不含 build/） */
function iconFile(name: 'icon.png'): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(repoRoot(), 'build', name)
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
    try {
      mainWindow.webContents.send('boot:state-changed', bootState)
    } catch {
      // 退出过程中渲染帧可能已销毁，推状态失败不影响退出
    }
  }
  refreshTray()
}

function startChild(
  name: string,
  entry: string,
  env: NodeJS.ProcessEnv,
  cwd?: string,
  args: string[] = [],
): ChildProcess | null {
  if (!existsSync(entry)) {
    console.warn(`[shell] ${name} 产物不存在，已跳过：${entry}`)
    return null
  }
  // stdin 给管道：壳被强杀时管道关闭，服务端据此自行退出，不会留下占着端口的孤儿进程
  // 末位 'ipc' 不能省：fork 依赖它建父子通道，否则直接抛 ERR_CHILD_PROCESS_IPC_REQUIRED
  const child = fork(entry, args, {
    env: { ...process.env, ...env },
    ...(cwd ? { cwd } : {}),
    stdio: ['pipe', 'inherit', 'inherit', 'ipc'],
  })
  child.on('exit', (code, signal) => {
    console.log(`[shell] ${name} 退出 code=${code} signal=${signal}`)
    // 服务端意外退出：状态回落为 failed，渲染层会退回启动页而不是继续用死接口
    if (name === 'server' && bootState.server !== 'failed') {
      updateBoot({ server: 'failed', message: '服务端已退出，请重试' })
    }
    // GIS 同理：进程没了就不可能就绪，别让启动页一直转圈等到超时
    if (name === 'gis') {
      gisChild = null
      if (bootState.gis !== 'failed') updateBoot({ gis: 'failed', message: 'GIS 已退出，请重试' })
    }
  })
  child.on('error', (error) => {
    console.error(`[shell] ${name} 启动失败`, error)
    if (name === 'server') updateBoot({ server: 'failed', message: `服务端启动失败：${error.message}` })
  })
  children.push(child)
  return child
}

/** 端口是否已被占用：用来区分"启动慢"与"根本起不来（残留进程占着）" */
function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port })
    let settled = false
    const done = (result: boolean): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(result)
    }
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
    setTimeout(() => done(false), 400)
  })
}

function startServices(): void {
  bootStartedAt = Date.now()
  updateBoot({ server: 'starting', gis: 'starting', message: '正在启动服务端…' })

  void isPortInUse(SERVER_PORT).then((occupied) => {
    if (!occupied) return
    // 已占端口时不再傻等 30s：直接把真实原因写到启动页
    updateBoot({
      server: 'failed',
      message: `端口 ${SERVER_PORT} 已被占用（多半是上次异常退出的残留进程），请先结束它再重试`,
    })
  })

  const server = startChild('server', serverEntry(), {
    CORE_PORT: String(SERVER_PORT),
    CORE_HOST: '127.0.0.1',
    // 服务端调 GIS REST（发布 TIF）时用，端口不写死在服务端里
    GIS_BASE_URL: `http://127.0.0.1:${GIS_PORT}`,
    APP_VERSION: app.getVersion(),
    // 允许服务端在壳消失（stdin 管道 EOF）时自行退出，避免孤儿进程占端口
    CORE_PARENT_WATCHDOG: '1',
  })
  if (!server) updateBoot({ server: 'failed', message: '服务端产物缺失（请先 pnpm build:apps）' })

  spawnGis()
}

/** 启动 GIS 子进程；重试时若 GIS 已退出，也走这里重新拉起 */
function spawnGis(): void {
  // geoserver-ts 默认监听 0.0.0.0，必须显式收敛到回环
  const gisPath = gisEntry()
  // 经 gis-runner（看门狗）拉起 GIS：壳被强杀/崩溃时 runner 会结束 GIS，不留孤儿占端口/锁文件；
  // cwd 由 runner 设为 gisPath 所在目录（管理界面的 dist/web 按 cwd 解析）
  const gis = startChild(
    'gis',
    path.join(__dirname, 'gis-runner.js'),
    {
      NODE_ENV: 'production',
      GEOSERVER_TS_DEMO: 'false',
      GEOSERVER_TS_DATA_DIR: path.join(app.getPath('userData'), 'gis'),
      GEOSERVER_TS__HTTP__PORT: String(GIS_PORT),
      GEOSERVER_TS__HTTP__HOST: '127.0.0.1',
    },
    undefined,
    [gisPath],
  )
  gisChild = gis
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

/** 后台探测 GIS 就绪并推给渲染层。可重复调用（已有轮询在跑时忽略） */
function watchGis(): void {
  if (gisWatching || bootState.gis === 'missing' || bootState.gis === 'ready') return
  gisWatching = true
  void (async () => {
    try {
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
    } finally {
      gisWatching = false
    }
  })()
}

/** 窗口回到前台（托盘点击 / 二次启动 / 关闭后重开都走这里） */
function showWindow(): void {
  if (!mainWindow) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function hideWindow(): void {
  mainWindow?.hide()
}

function trayIcon(): Electron.NativeImage {
  const iconPath = iconFile('icon.png')
  if (!existsSync(iconPath)) return nativeImage.createEmpty()
  return nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
}

function trayLabel(state: BootState['server'] | BootState['gis']): string {
  if (state === 'ready') return '已就绪'
  if (state === 'failed') return '不可用'
  if (state === 'missing') return '未安装'
  return '启动中'
}

/**
 * 托盘：关闭窗口后程序仍驻留、服务继续跑（与旧版一致）。
 * 菜单里的状态跟 bootState 同步刷新，避免"看着还是启动中"的错觉。
 */
function createTray(): void {
  if (tray) return
  tray = new Tray(trayIcon())
  tray.setToolTip('SA Box')
  tray.on('click', showWindow)
  tray.on('double-click', showWindow)
  refreshTray()
}

function refreshTray(): void {
  if (!tray) return
  tray.setToolTip(`SA Box — 服务端${trayLabel(bootState.server)}`)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `服务端：${trayLabel(bootState.server)}`, enabled: false },
      { label: `GIS：${trayLabel(bootState.gis)}`, enabled: false },
      { type: 'separator' },
      { label: '显示主窗口', click: showWindow },
      { label: '隐藏到托盘', click: hideWindow },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          isQuitting = true
          app.quit()
        },
      },
    ]),
  )
}

function createWindow(): void {
  const iconPath = iconFile('icon.png')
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

  // 开发期把渲染层 console 转发到主进程终端：调地图/三维这类页面时，终端里也能看到报错
  if (!app.isPackaged) {
    const contents = mainWindow.webContents as unknown as {
      on: (event: string, listener: (...args: unknown[]) => void) => void
    }
    contents.on('console-message', (...args) => {
      const details = args[0] as { message?: string; level?: string }
      const message = typeof args[2] === 'string' ? args[2] : details?.message
      console.log(`[renderer] ${String(message ?? '')}`)
    })
  }

  if (app.isPackaged) {
    void mainWindow.loadFile(path.join(repoRoot(), 'apps/renderer/dist/index.html'))
  } else {
    void mainWindow.loadURL(RENDERER_URL)
  }

  /**
   * 关闭按钮不直接退程序：交给渲染层确认（收进托盘 / 退出应用）。
   * 只有 isQuitting（托盘菜单退出、确认框选退出）才真正关闭窗口。
   */
  mainWindow.on('close', (event) => {
    if (isQuitting) return
    event.preventDefault()
    mainWindow?.webContents.send('app:close-requested')
  })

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
    // Electron 的应用数据根目录（Chromium 缓存、Local Storage 等）—— 不是安装目录，也不等于 GIS 数据目录
    userData: app.getPath('userData'),
    // GIS 引擎的数据目录（壳启动 GIS 时传的 GEOSERVER_TS_DATA_DIR 就是它）
    gisDataDir: path.join(app.getPath('userData'), 'gis'),
    // 程序目录：打包后是安装目录（exe 所在目录）；开发模式是仓库根目录
    installDir: app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath(),
    ports: { server: SERVER_PORT, gis: GIS_PORT },
  }))
  ipcMain.handle('app:open-external', (_event: IpcMainInvokeEvent, url: unknown) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false
    void shell.openExternal(url)
    return true
  })

  /** 打开本机路径（文件夹 → 资源管理器；文件 → 系统默认程序）。只收绝对路径，相对路径/命令一律拒绝 */
  ipcMain.handle('app:open-path', async (_event: IpcMainInvokeEvent, target: unknown): Promise<boolean> => {
    if (typeof target !== 'string') return false
    const value = target.trim()
    if (!value || !path.isAbsolute(value)) return false
    const error = await shell.openPath(value)
    return error === ''
  })

  /** 地图页「选择 TIF 文件」：原生多选文件框，只列出 .tif/.tiff；取消返回空数组 */
  ipcMain.handle('map:select-tif-files', async (): Promise<string[]> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择 GeoTIFF 文件',
      buttonLabel: '选择',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'GeoTIFF', extensions: ['tif', 'tiff'] }],
    }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return result.canceled ? [] : result.filePaths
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
  /** 关闭确认框的选择：收进托盘只隐藏窗口，服务继续跑 */
  ipcMain.handle('app:close-action', (_event, action: unknown) => {
    if (action === 'tray') {
      hideWindow()
      return 'tray'
    }
    if (action === 'quit') {
      isQuitting = true
      app.quit()
      return 'quit'
    }
    return 'cancel'
  })
  /** 启动页"重试"：清掉旧状态重新等（子进程还活着就只等待，不重复 fork） */
  ipcMain.handle('boot:retry', async () => {
    bootStartedAt = Date.now()
    if (children.length === 0) startServices()
    await waitForServer()
    // GIS 也要一并重试：进程没了就重新拉起，还活着就重新探一轮，别停在旧的 failed 状态
    if (bootState.gis === 'failed') {
      updateBoot({ gis: 'starting' })
      if (!gisChild) spawnGis()
    }
    watchGis()
    return bootState
  })
}

/** 结束整棵进程树：Windows 用 taskkill /T /F（GIS 是 runner 的子进程，单杀 runner 不够保险） */
function killTree(pid: number | undefined): void {
  if (!pid) return
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      return
    } catch {
      // 退回 process.kill
    }
  }
  try {
    process.kill(pid)
  } catch {
    // 已退出
  }
}

function stopServices(): void {
  for (const child of children) {
    if (child.killed || child.exitCode !== null) continue
    // 同步杀掉整棵树：壳退出前子进程（尤其 GIS）必须真的结束，否则会占着端口/安装目录文件
    killTree(child.pid)
    try {
      child.kill()
    } catch (error) {
      console.warn('[shell] 结束子进程失败', error)
    }
  }
  children.length = 0
  gisChild = null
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
    // 再次启动时把已有窗口叫回来（可能正藏在托盘里）
    showWindow()
  })

  void app.whenReady().then(() => {
    // Windows 任务栏/通知需要显式 AppUserModelID，否则托盘气泡与任务栏分组会异常
    app.setAppUserModelId('com.example.sabox')
    registerIpc()
    startServices()
    // 先开窗（渲染层显示启动页），再等就绪；就绪后由渲染层自动进入业务页
    createWindow()
    createTray()
    void waitForServer()
    watchGis()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
      else showWindow()
    })
  })

  // 有托盘时关窗不退程序；真正退出走托盘菜单或关闭确认里的「退出应用」
  app.on('window-all-closed', () => {
    if (isQuitting) app.quit()
  })
  app.on('before-quit', () => {
    isQuitting = true
    stopServices()
  })
  app.on('will-quit', () => {
    tray?.destroy()
    tray = null
    stopServices()
  })
  process.on('exit', stopServices)
}
