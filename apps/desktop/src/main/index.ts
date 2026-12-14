import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, ipcMain, nativeTheme } from 'electron'
import { AppLogger } from '@gis/log-manager'
import {
  ConfigManager,
} from '@gis/config-manager'
import { ServiceManager } from '@gis/service-manager'
import type { ServiceId, WindowState } from '@gis/shared'
import { IPC, SERVICE_IDS } from '@gis/shared'
import { resolveAppPaths } from './paths'
import { Secrets } from './secrets'
import { createMainWindow } from './window'
import { AppTray } from './tray'
import { broadcastServiceStatus, registerIpc } from './ipc'
import { createServiceAudit } from './audit'

let mainWindow: BrowserWindow | null = null
let tray: AppTray | null = null
let manager: ServiceManager | null = null
let configManager: ConfigManager | null = null
let logger: AppLogger | null = null
let ipcHandle: { dispose: () => void } | null = null
let quitting = false
let lastWindowState: WindowState = { maximized: false, focused: true }

/** 允许通过 --set-secret 写入凭据的服务白名单 */
const secretsStoreIds: ServiceId[] = [...SERVICE_IDS]

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    showMainWindow()
  })
  app.whenReady().then(bootstrap).catch((error) => {
    console.error('[bootstrap] 初始化失败', error)
    app.exit(1)
  })
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (configManager && logger) {
      mainWindow = buildWindow(configManager)
    }
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (!mainWindow.isVisible()) mainWindow.show()
  mainWindow.focus()
}

function buildWindow(cm: ConfigManager): BrowserWindow {
  const window = createMainWindow({
    preloadPath: path.join(app.getAppPath(), 'apps/desktop/dist/preload/index.cjs'),
    devServerUrl: process.env.VITE_DEV_SERVER_URL,
    config: cm.getApp(),
    onStateChange: (state) => {
      lastWindowState = state
      if (window.isDestroyed()) return
      window.webContents.send(IPC.windowStateChanged, state)
    },
    onCloseRequested: () => {
      if (quitting) {
        window.destroy()
        return
      }
      if (window.isDestroyed()) return
      if (window.isMinimized()) window.restore()
      if (!window.isVisible()) window.show()
      window.focus()
      // 由渲染层展示 AntD 自定义关闭确认框，主进程只等待用户选择
      window.webContents.send(IPC.appCloseRequested)
    },
  })

  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })
  return window
}

async function bootstrap(): Promise<void> {
  const paths = resolveAppPaths()
  logger = new AppLogger({
    dir: paths.logsDir,
    fileName: 'desktop.log',
    mirrorToConsole: !app.isPackaged,
  })
  logger.info('desktop', 'app.start', '桌面程序启动', {
    version: app.getVersion(),
    dataDir: paths.dataDir,
    dataDirMode: paths.dataDirMode,
  })

  configManager = new ConfigManager({
    configDir: paths.configDir,
    dataDir: paths.dataDir,
    onWarn: (message) => logger?.warn('desktop', 'config.warn', message),
  })
  await configManager.init()

  nativeTheme.themeSource = configManager.getApp().appearance.theme

  const secrets = new Secrets(path.join(paths.configDir, 'secrets.json'))
  await secrets.probeAvailability()

  // 安装器 / 自动化用的凭据注入：--set-secret=<serviceId>:<value>
  // 凭据经 safeStorage 加密后落盘，明文只存在于本次进程内存
  const secretArgs = process.argv.filter((arg) => arg.startsWith('--set-secret='))
  if (secretArgs.length > 0) {
    for (const arg of secretArgs) {
      const payload = arg.slice('--set-secret='.length)
      const separator = payload.indexOf(':')
      if (separator <= 0) continue
      const id = payload.slice(0, separator) as ServiceId
      const value = payload.slice(separator + 1)
      if (!secretsStoreIds.includes(id)) continue
      try {
        secrets.set(id, value)
        logger.info('desktop', 'secret.provisioned', `已写入 ${id} 凭据`, { serviceId: id })
      } catch (error) {
        logger.error('desktop', 'secret.provision-failed', (error as Error).message)
      }
    }
    app.exit(0)
    return
  }

  // 服务凭据：SQLite 版后端不再需要数据库密码，凭据存储保留给运维注入使用
  manager = new ServiceManager({
    config: configManager.getServices(),
    logger,
    logDir: path.join(paths.logsDir, 'services'),
    dataDir: paths.dataDir,
    servicesDir: paths.servicesDir,
    appRoot: paths.root,
    autoRestart: configManager.getApp().behavior.autoRestartOnCrash,
    onStatusChange: (services) => {
      broadcastServiceStatus(services)
      tray?.refresh()
    },
    onLog: (event) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (window.isDestroyed()) continue
        window.webContents.send(IPC.serviceLogStream, event)
      }
    },
  })

  await manager.init()
  const audit = createServiceAudit(paths.logsDir, logger)

  // 打包后的首次启动：先展示设置向导（端口/数据目录），不自动拉起服务。
  // 自检模式忽略向导，保证 CI / 技术验证仍能直接收敛。
  const setupRequired =
    app.isPackaged &&
    !process.argv.includes('--self-test') &&
    !fs.existsSync(path.join(paths.dataDir, '.setup-complete'))

  // 启动即全量拉起后端，用户不需要手动点启动。
  // 放在窗口创建之前触发（不阻塞），窗口打开时服务已在启动中。
  const shouldAutoStart =
    configManager.getApp().behavior.startServicesOnLaunch && !setupRequired
  let autoStartPromise: Promise<unknown> = Promise.resolve()
  if (shouldAutoStart) {
    logger.info('desktop', 'services.autostart', '按配置自动启动全部受管服务')
    autoStartPromise = manager.startAll().then((result) => {
      audit('startAll', null, 'autostart', result)
      return result
    })
  }

  // 无窗口自检：electron . --self-test [--start|--wait-ready]
  // 用于 CI 与技术验证，直接输出真实探测结果后退出
  if (process.argv.includes('--self-test')) {
    if (process.argv.includes('--start')) {
      const result = await manager.startAll()
      audit('startAll', null, 'selftest', result)
    } else if (process.argv.includes('--wait-ready') && shouldAutoStart) {
      // 等待自动拉起收敛，证明「启动即全量」确实生效
      await autoStartPromise
    }
    const statuses = manager.getStatuses()
    const summary = {
      generatedAt: new Date().toISOString(),
      app: {
        version: app.getVersion(),
        electron: process.versions.electron,
        node: process.versions.node,
        packaged: app.isPackaged,
      },
      paths: {
        dataDir: paths.dataDir,
        dataDirMode: paths.dataDirMode,
        logsDir: paths.logsDir,
      },
      services: statuses.map((s) => ({
        id: s.id,
        name: s.name,
        mode: s.mode,
        status: s.status,
        endpoint: `${s.host}:${s.port ?? '-'}`,
        installed: s.installed,
        health: s.health
          ? { ok: s.health.ok, reachable: s.health.reachable, code: s.health.code, detail: s.health.detail }
          : null,
        message: s.errorMessage,
      })),
    }
    process.stdout.write(`__SELF_TEST__${JSON.stringify(summary, null, 2)}\n`)
    await manager.dispose()
    app.exit(0)
    return
  }

  ipcHandle = registerIpc({
    paths,
    configManager,
    serviceManager: manager,
    secrets,
    logger,
    setupRequired,
    getMainWindow: () => mainWindow,
  })

  mainWindow = buildWindow(configManager)
  mainWindow.once('ready-to-show', () => {
    if (configManager?.getApp().window.maximized) mainWindow?.maximize()
  })

  const captureDir = process.argv.find((arg) => arg.startsWith('--capture-ui='))?.split('=')[1]
  if (captureDir) {
    mainWindow.webContents.once('did-finish-load', () => {
      void captureUi(captureDir)
    })
  }

  tray = new AppTray({
    onShow: () => showMainWindow(),
    onQuit: () => app.quit(),
    onStartAll: () => {
      void manager?.startAll().then((result) => {
        audit('startAll', null, 'tray', result)
        if (!result.ok) logger?.warn('desktop', 'tray.start-all', result.message ?? '部分服务启动失败')
      })
    },
    onStopAll: () => {
      void manager?.stopAll().then((result) => {
        audit('stopAll', null, 'tray', result)
      })
    },
    getStatuses: () => manager?.getStatuses() ?? [],
    onOpenService: (id: ServiceId) => {
      showMainWindow()
      mainWindow?.webContents.send(IPC.appNavigate, `/service/overview?service=${id}`)
    },
  })
  tray.create()

  // 关闭确认框由渲染层用 AntD 组件展示，这里只执行用户选择
  ipcMain.handle(IPC.appCloseAction, (_event, action: unknown) => {
    if (action === 'quit') {
      app.quit()
      return { ok: true }
    }
    if (action === 'tray') {
      mainWindow?.hide()
      logger?.info('desktop', 'window.hidden', '窗口已最小化到托盘，本地服务继续运行')
      tray?.notify('SA Box', '已最小化到托盘，本地服务继续运行；右键托盘图标可退出应用。')
      return { ok: true }
    }
    if (action === 'cancel') return { ok: true }
    return { ok: false, code: 'INVALID_ACTION', message: '未知关闭操作' }
  })

  app.on('activate', () => showMainWindow())
}

/**
 * 开发期界面走查：逐路由截图，供人工与自动化视觉审查。
 * 不属于生产功能，仅在显式传入 --capture-ui 时启用。
 */
async function captureUi(dir: string): Promise<void> {
  const routes: [string, string, string][] = [
    ['home', '/business', `!!document.querySelector('.hero h1')`],
    ['projects', '/business/projects', `document.querySelector('.page-header h1')?.textContent?.trim() === '项目管理'`],
    ['layers', '/business/layers', `document.querySelector('.page-header h1')?.textContent?.trim() === '图层资源'`],
    [
      'service-overview',
      '/service/overview',
      `document.querySelector('.console-head h1')?.textContent?.trim() === '服务概览'`,
    ],
    [
      'service-logs',
      '/service/logs',
      `document.querySelector('.page-header h1')?.textContent?.trim() === '日志'`,
    ],
    [
      'service-ports',
      '/service/ports',
      `document.querySelector('.page-header h1')?.textContent?.trim() === '端口与网络'`,
    ],
    [
      'service-config',
      '/service/config',
      `document.querySelector('.page-header h1')?.textContent?.trim() === '配置'`,
    ],
    [
      'service-diagnostics',
      '/service/diagnostics',
      `document.querySelector('.page-header h1')?.textContent?.trim() === '诊断与关于'`,
    ],
  ]
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  try {
    fs.mkdirSync(dir, { recursive: true })
    // 截图前确保服务已收敛（startAll 对已运行服务是幂等的）
    await manager?.startAll()

    for (const [name, hash, readyExpression] of routes) {
      // 整页重载而不是改 hash：hash 变更在截图工具里会有滞后，整页加载最稳
      const base = (mainWindow?.webContents.getURL() ?? '').split('#')[0]
      if (!base) break
      await mainWindow?.loadURL(`${base}#${hash}`)
      for (let attempt = 0; attempt < 32; attempt += 1) {
        const ready = await mainWindow?.webContents.executeJavaScript(readyExpression)
        if (ready) break
        await wait(150)
      }
      // 再等数据加载（端口扫描 / 诊断）
      await wait(1800)
      const image = await mainWindow?.webContents.capturePage()
      if (image) fs.writeFileSync(path.join(dir, `${name}.png`), image.toPNG())
    }
  } catch (error) {
    logger?.error('desktop', 'capture.failed', (error as Error).message)
  } finally {
    await manager?.dispose()
    app.exit(0)
  }
}

app.on('window-all-closed', () => {
  // 关闭窗口不等于退出：托盘常驻（方案 §6.3）
  if (process.platform !== 'darwin') {
    // 保留进程；退出由托盘菜单或 before-quit 触发
  }
})

app.on('before-quit', (event) => {
  if (quitting) return
  event.preventDefault()
  quitting = true

  // 先立即销毁窗口，用户不再看到“程序还在等停服”的过程
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      win.destroy()
    } catch {
      // 忽略已销毁窗口
    }
  }

  try {
    // 不等待优雅停止、不按依赖排序：所有服务并行下发强制终止命令
    manager?.terminateAllImmediately()
  } catch (error) {
    logger?.error('desktop', 'app.quit.error', (error as Error).message)
  }

  ipcHandle?.dispose()
  tray?.destroy()
  logger?.info('desktop', 'app.exit', '窗口已关闭，服务终止命令已并行下发，进程退出')
  // 给终止命令一个极短的下发窗口，随后立即退出
  setTimeout(() => app.exit(0), 150)
})

process.on('uncaughtException', (error) => {
  logger?.error('desktop', 'uncaught-exception', error.message, { stack: error.stack })
  console.error(error)
})

process.on('unhandledRejection', (reason) => {
  logger?.error('desktop', 'unhandled-rejection', String(reason))
})

export { lastWindowState }
