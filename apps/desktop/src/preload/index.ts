import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

/**
 * Preload：只暴露白名单能力。
 * 渲染层拿不到 require / fs / child_process，也没有任意命令执行入口。
 */
const api = {
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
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
}

export type DesktopApi = typeof api

contextBridge.exposeInMainWorld('desktop', api)
