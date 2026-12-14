import type { DesktopApi } from '@/env'

/**
 * 唯一访问桌面能力的入口：渲染层不允许直接 import electron。
 * 非 Electron 环境（浏览器里跑 Vite）访问会抛错，页面按此降级展示。
 */
export const desktopAvailable: boolean = typeof window !== 'undefined' && Boolean(window.desktop)

export function getDesktop(): DesktopApi {
  if (!window.desktop) {
    throw new Error('桌面运行时未就绪：请通过 pnpm dev 启动 Electron')
  }
  return window.desktop
}
