import fs from 'node:fs'
import path from 'node:path'
import { app, nativeImage, type NativeImage } from 'electron'

/**
 * 应用图标来源。
 *
 * - 仓库内：`build/icon.png`（构建时同时生成 `build/icon.ico` 供 exe / 安装包使用）
 * - 打包后：`extraResources` 会把同一张 PNG 复制到 `resources/icon.png`
 *
 * 窗口与托盘都从这里取图，避免图标出现两份实现。
 */
function iconFile(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(app.getAppPath(), 'build', 'icon.png')
}

export function loadAppIcon(size?: number): NativeImage {
  const file = iconFile()
  if (!fs.existsSync(file)) {
    console.warn(`[icon] 未找到应用图标：${file}`)
    return nativeImage.createEmpty()
  }
  const image = nativeImage.createFromPath(file)
  if (image.isEmpty()) {
    console.warn(`[icon] 图标加载失败：${file}`)
    return image
  }
  return size ? image.resize({ width: size, height: size, quality: 'best' }) : image
}
