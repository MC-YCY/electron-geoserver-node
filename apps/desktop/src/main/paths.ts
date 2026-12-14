import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

export interface AppPaths {
  /** 程序资源根目录 */
  root: string
  dataDir: string
  dataDirMode: 'portable' | 'installed'
  /** 随包服务目录：开发时为工程根目录下 services，打包后为 resources/services */
  servicesDir: string
  configDir: string
  logsDir: string
  dataServicesDir: string
  backupsDir: string
  tempDir: string
  diagnosticsDir: string
}

function isWritableSync(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.accessSync(dir, fs.constants.W_OK)
    return true
  } catch {
    return false
  }
}

/** 首启向导写入的数据目录模式引导文件（位于系统 AppData，先于 userdata 解析） */
export function bootstrapConfigPath(): string {
  return path.join(app.getPath('appData'), app.getName(), 'bootstrap.json')
}

function readPreferredDataDirMode(): 'portable' | 'installed' | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(bootstrapConfigPath(), 'utf8')) as {
      dataDirMode?: unknown
    }
    return parsed.dataDirMode === 'portable' || parsed.dataDirMode === 'installed'
      ? parsed.dataDirMode
      : null
  } catch {
    return null
  }
}

/**
 * 用户数据目录解析（方案 §3.2 / §12.2）。
 * 绿色版：程序目录旁 userdata，可随目录整体移动；
 * 安装版：exe 目录通常不可写，退回系统用户数据目录。
 * 程序二进制与用户数据严格分离，升级不得覆盖数据。
 */
export function resolveAppPaths(): AppPaths {
  let dataDir: string
  let dataDirMode: 'portable' | 'installed'

  if (!app.isPackaged) {
    const root = app.getAppPath()
    dataDir = path.join(root, 'userdata')
    dataDirMode = 'portable'
  } else {
    const exeDir = path.dirname(app.getPath('exe'))
    const portableDir = path.join(exeDir, 'userdata')
    const preferred = readPreferredDataDirMode()
    if (preferred === 'installed') {
      dataDir = app.getPath('userData')
      dataDirMode = 'installed'
    } else if (preferred === 'portable' && isWritableSync(portableDir)) {
      dataDir = portableDir
      dataDirMode = 'portable'
    } else if (isWritableSync(portableDir)) {
      dataDir = portableDir
      dataDirMode = 'portable'
    } else {
      dataDir = app.getPath('userData')
      dataDirMode = 'installed'
    }
  }

  const servicesDir = app.isPackaged
    ? path.join(process.resourcesPath, 'services')
    : path.join(app.getAppPath(), 'services')

  const configDir = path.join(dataDir, 'config')
  const logsDir = path.join(dataDir, 'logs')
  const dataServicesDir = path.join(dataDir, 'data')
  const backupsDir = path.join(dataDir, 'backups')
  const tempDir = path.join(dataDir, 'temp')
  const diagnosticsDir = path.join(dataDir, 'diagnostics')

  for (const dir of [dataDir, configDir, logsDir, dataServicesDir, backupsDir, tempDir, diagnosticsDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }

  // 各服务的数据目录（SQLite 库文件与 GeoServer data_dir 都必须先存在才能启动）
  for (const dir of [
    path.join(dataServicesDir, 'ruoyi'),
    path.join(dataServicesDir, 'ruoyi', 'uploadPath'),
    path.join(dataServicesDir, 'geoserver', 'data_dir'),
  ]) {
    fs.mkdirSync(dir, { recursive: true })
  }

  return {
    root: app.getAppPath(),
    dataDir,
    dataDirMode,
    servicesDir,
    configDir,
    logsDir,
    dataServicesDir,
    backupsDir,
    tempDir,
    diagnosticsDir,
  }
}
