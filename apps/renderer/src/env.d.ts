/// <reference types="vite/client" />

/**
 * Preload 暴露的能力（与 apps/desktop/src/preload/index.ts 保持一致）。
 * 模板刻意不引入共享类型包：两处形状一致、复制成本低，比多一层内部包更好维护。
 */
export type BootStep = 'starting' | 'ready' | 'failed' | 'missing'

export interface BootState {
  server: BootStep
  gis: BootStep
  message: string
  elapsedMs: number
}

export interface DesktopApi {
  app: {
    info(): Promise<{
      version: string
      electron: string
      node: string
      platform: string
      isPackaged: boolean
      /** Electron 应用数据根目录（userData） */
      userData: string
      /** GIS 引擎数据目录（userData/gis） */
      gisDataDir: string
      /** 程序目录：打包后为安装目录，开发模式为仓库根目录 */
      installDir: string
      ports: { server: number; gis: number }
    }>
    openExternal(url: string): Promise<boolean>
    /** 打开本机绝对路径（目录或文件），成功返回 true */
    openPath(target: string): Promise<boolean>
    onCloseRequested(listener: () => void): () => void
    closeAction(action: 'tray' | 'quit'): Promise<'tray' | 'quit' | 'cancel'>
  }
  window: {
    minimize(): Promise<void>
    toggleMaximize(): Promise<boolean>
    close(): Promise<void>
    getState(): Promise<{ maximized: boolean }>
    onStateChange(listener: (state: { maximized: boolean }) => void): () => void
  }
  boot: {
    getState(): Promise<BootState>
    retry(): Promise<BootState>
    onStateChange(listener: (state: BootState) => void): () => void
  }
  /** 地图模块：原生多选文件框（选 GeoTIFF 文件；取消为 []） */
  map: {
    selectTifFiles(): Promise<string[]>
  }
}

declare global {
  interface Window {
    desktop?: DesktopApi
  }
}

export {}
