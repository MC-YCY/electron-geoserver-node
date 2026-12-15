import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

/**
 * Preload：只暴露白名单能力。
 * 渲染层拿不到 require / fs / child_process，也没有任意命令执行入口。
 */
function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
    /** 打开本机绝对路径：目录 → 资源管理器，文件 → 系统默认程序；成功返回 true */
    openPath: (target: string) => ipcRenderer.invoke('app:open-path', target),
    /** 点了关闭按钮：壳只发通知，具体收进托盘还是退出由渲染层弹确认框决定 */
    onCloseRequested: (listener: () => void) => subscribe<void>('app:close-requested', listener),
    closeAction: (action: 'tray' | 'quit') => ipcRenderer.invoke('app:close-action', action),
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    getState: () => ipcRenderer.invoke('window:state'),
    onStateChange: (listener: (state: { maximized: boolean }) => void) => {
      const handler = (_event: IpcRendererEvent, state: { maximized: boolean }) => listener(state)
      ipcRenderer.on('window:state-changed', handler)
      return () => ipcRenderer.removeListener('window:state-changed', handler)
    },
  },
  /** 服务端就绪状态：业务页路由守卫据此决定放行还是停在启动页 */
  boot: {
    getState: () => ipcRenderer.invoke('boot:state'),
    retry: () => ipcRenderer.invoke('boot:retry'),
    onStateChange: (listener: (state: unknown) => void) => {
      const handler = (_event: IpcRendererEvent, state: unknown) => listener(state)
      ipcRenderer.on('boot:state-changed', handler)
      return () => ipcRenderer.removeListener('boot:state-changed', handler)
    },
  },
  /** 地图模块：原生多选文件框（选 GeoTIFF 文件；取消返回空数组） */
  map: {
    selectTifFiles: (): Promise<string[]> => ipcRenderer.invoke('map:select-tif-files'),
  },
}

export type DesktopApi = typeof api

contextBridge.exposeInMainWorld('desktop', api)
