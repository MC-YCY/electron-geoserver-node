import type { DesktopApi } from '@gis/shared'

/**
 * 唯一访问桌面能力的入口。
 * 渲染层不允许直接 import electron 或 Node 模块。
 */
export const desktopAvailable = typeof window !== 'undefined' && Boolean(window.desktop)

export function getDesktop(): DesktopApi {
  if (!desktopAvailable) {
    throw new Error('桌面运行时未就绪：请通过 Electron 启动应用（pnpm dev）')
  }
  return window.desktop
}

export const desktop: DesktopApi = desktopAvailable
  ? window.desktop
  : (new Proxy({} as DesktopApi, {
      get() {
        throw new Error('桌面运行时未就绪：请通过 Electron 启动应用（pnpm dev）')
      },
    }) as DesktopApi)
