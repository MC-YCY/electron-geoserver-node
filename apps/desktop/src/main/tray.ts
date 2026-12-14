import { Menu, Tray, type NativeImage } from 'electron'
import type { ServiceRuntimeStatus } from '@gis/shared'
import { STATUS_LABEL, computeOverallStatus, OVERALL_LABEL } from '@gis/shared'
import { loadAppIcon } from './icon'

export interface TrayOptions {
  onShow: () => void
  onQuit: () => void
  onStartAll: () => void
  onStopAll: () => void
  getStatuses: () => ServiceRuntimeStatus[]
  onOpenService: (id: ServiceRuntimeStatus['id']) => void
}

export class AppTray {
  private tray: Tray | null = null
  private readonly options: TrayOptions

  constructor(options: TrayOptions) {
    this.options = options
  }

  create(): void {
    const icon: NativeImage = loadAppIcon(32)
    this.tray = new Tray(icon)
    this.tray.setToolTip('SA Box')
    this.tray.on('click', () => this.options.onShow())
    this.tray.on('double-click', () => this.options.onShow())
    this.refresh()
  }

  refresh(): void {
    if (!this.tray) return
    const statuses = this.options.getStatuses().filter((s) => s.mode !== 'disabled')
    const overall = computeOverallStatus(statuses)

    const serviceItems: Electron.MenuItemConstructorOptions[] = statuses.map((service) => ({
      label: `${service.name} — ${STATUS_LABEL[service.status]}${service.port ? ` :${service.port}` : ''}`,
      click: () => this.options.onOpenService(service.id),
    }))

    const menu = Menu.buildFromTemplate([
      { label: `总体状态：${OVERALL_LABEL[overall]}`, enabled: false },
      { type: 'separator' },
      ...(serviceItems.length > 0 ? serviceItems : [{ label: '暂无服务', enabled: false }]),
      { type: 'separator' },
      { label: '显示主窗口', click: () => this.options.onShow() },
      { label: '启动全部服务', click: () => this.options.onStartAll() },
      { label: '停止全部服务', click: () => this.options.onStopAll() },
      { type: 'separator' },
      { label: '退出', click: () => this.options.onQuit() },
    ])
    this.tray.setContextMenu(menu)
    this.tray.setToolTip(`SA Box — ${OVERALL_LABEL[overall]}`)
  }

  destroy(): void {
    this.tray?.destroy()
    this.tray = null
  }

  /** 关闭窗口后提示服务仍在托盘运行 */
  notify(title: string, content: string): void {
    this.tray?.displayBalloon({ title, content })
  }
}
