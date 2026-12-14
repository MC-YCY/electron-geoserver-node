import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DesktopApi } from '@gis/shared'
import { IPC } from '@gis/shared'

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

/**
 * Preload 只暴露强类型白名单 API（方案 §10.4）。
 * 渲染层拿不到 require、fs、child_process 或任意命令执行入口。
 */
const api: DesktopApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.appInfo),
    quit: () => ipcRenderer.invoke(IPC.appQuit),
    revealPath: (target) => ipcRenderer.invoke(IPC.appRevealPath, target),
    completeSetup: () => ipcRenderer.invoke(IPC.appCompleteSetup),
    setDataDirMode: (mode) => ipcRenderer.invoke(IPC.appSetDataDirMode, mode),
    relaunch: () => ipcRenderer.invoke(IPC.appRelaunch),
    onCloseRequested: (listener) => subscribe<void>(IPC.appCloseRequested, listener),
    closeAction: (action) => ipcRenderer.invoke(IPC.appCloseAction, action),
    onNavigate: (listener) => subscribe<string>(IPC.appNavigate, listener),
  },
  window: {
    minimize: () => ipcRenderer.invoke(IPC.windowMinimize),
    toggleMaximize: () => ipcRenderer.invoke(IPC.windowToggleMaximize),
    close: () => ipcRenderer.invoke(IPC.windowClose),
    getState: () => ipcRenderer.invoke(IPC.windowState),
    onStateChange: (listener) => subscribe(IPC.windowStateChanged, listener),
  },
  services: {
    list: () => ipcRenderer.invoke(IPC.servicesList),
    refresh: () => ipcRenderer.invoke(IPC.servicesRefresh),
    get: (id) => ipcRenderer.invoke(IPC.serviceGet, id),
    start: (id) => ipcRenderer.invoke(IPC.serviceStart, id),
    stop: (id) => ipcRenderer.invoke(IPC.serviceStop, id),
    restart: (id) => ipcRenderer.invoke(IPC.serviceRestart, id),
    startAll: () => ipcRenderer.invoke(IPC.servicesStartAll),
    stopAll: () => ipcRenderer.invoke(IPC.servicesStopAll),
    healthCheck: (id) => ipcRenderer.invoke(IPC.serviceHealth, id),
    onStatusChange: (listener) => subscribe(IPC.servicesStatusChanged, listener),
    onLog: (listener) => subscribe(IPC.serviceLogStream, listener),
  },
  logs: {
    read: (query) => ipcRenderer.invoke(IPC.logsRead, query),
  },
  ports: {
    scan: (ports) => ipcRenderer.invoke(IPC.portsScan, ports),
    holders: (port) => ipcRenderer.invoke(IPC.portsHolders, port),
  },
  config: {
    get: () => ipcRenderer.invoke(IPC.configGet),
    saveServices: (next) => ipcRenderer.invoke(IPC.configSaveServices, next),
    setSecret: (id, password) => ipcRenderer.invoke(IPC.configSetSecret, id, password),
    clearSecret: (id) => ipcRenderer.invoke(IPC.configClearSecret, id),
  },
  diagnostics: {
    build: () => ipcRenderer.invoke(IPC.diagnosticsBuild),
    export: () => ipcRenderer.invoke(IPC.diagnosticsExport),
  },
}

contextBridge.exposeInMainWorld('desktop', api)
