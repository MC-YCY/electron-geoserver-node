import path from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import type { AppConfig, WindowState } from '@gis/shared'
import { loadAppIcon } from './icon'

export interface WindowOptions {
  preloadPath: string
  devServerUrl: string | undefined
  config: AppConfig
  onStateChange: (state: WindowState) => void
  onCloseRequested: () => void
}

const MIN_WIDTH = 1120
const MIN_HEIGHT = 700

function resolveRendererIndex(): string {
  return path.join(app.getAppPath(), 'apps/renderer/dist/index.html')
}

export function createMainWindow(options: WindowOptions): BrowserWindow {
  const { config } = options
  const window = new BrowserWindow({
    width: config.window.width,
    height: config.window.height,
    x: config.window.x,
    y: config.window.y,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    frame: false,
    backgroundColor: '#f4f6f9',
    title: 'SA Box',
    icon: loadAppIcon(256),
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  })

  if (config.window.maximized) window.maximize()

  window.once('ready-to-show', () => {
    window.show()
  })

  const emitState = () => {
    if (window.isDestroyed()) return
    options.onStateChange({ maximized: window.isMaximized(), focused: window.isFocused() })
  }
  for (const event of [
    'maximize',
    'unmaximize',
    'focus',
    'blur',
    'enter-full-screen',
    'leave-full-screen',
  ] as const) {
    // Electron 的事件重载无法用联合类型匹配，逐个注册
    window.on(event as 'maximize', emitState)
  }

  window.on('close', (event) => {
    // 关闭按钮的真实行为由主进程决定（收起托盘 / 退出程序）
    event.preventDefault()
    options.onCloseRequested()
  })

  // 外部链接一律走系统浏览器，禁止在应用内打开未知页面
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    const allowedDev = options.devServerUrl && url.startsWith(options.devServerUrl)
    if (!allowedDev) event.preventDefault()
  })

  if (options.devServerUrl) {
    void window.loadURL(options.devServerUrl)
  } else {
    void window.loadFile(resolveRendererIndex())
  }

  return window
}
