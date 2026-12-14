import type { AppConfig, ServiceConfigEntry, ServiceId, ServicesConfig } from '@gis/shared'
import { SERVICE_IDS } from '@gis/shared'

/** 2：移除 mysql / redis 服务，ruoyi 改为 SQLite 单文件数据库 */
export const CONFIG_SCHEMA_VERSION = 2

/**
 * 默认端口使用独立端口段，避开同机其他工程常占用的 19000/18080 等端口。
 * 端口只是默认建议，最终以配置与探测结果为准（方案 §5.1）。
 */
export const DEFAULT_PORTS: Record<ServiceId, number> = {
  ruoyi: 19000,
  geoserver: 18082,
}

export const DEFAULT_MODES: Record<ServiceId, ServiceConfigEntry['mode']> = {
  ruoyi: 'managed',
  geoserver: 'managed',
}

export const DEFAULT_HEALTH_PATH: Partial<Record<ServiceId, string>> = {
  ruoyi: '/captchaImage',
  geoserver: '/geoserver/web/',
}

/**
 * 服务产物随工程分发（`services/` 目录），路径一律使用占位符而不写死绝对路径：
 * - `{{servicesDir}}`：随包服务目录（开发时为工程根目录下 services）
 * - `{{dataDir}}`：用户数据目录
 * 迁移机器或改打包结构时无需改配置。
 */
export const DEFAULT_EXECUTABLES: Partial<Record<ServiceId, string>> = {
  ruoyi: '{{servicesDir}}/java/gis-service.jar',
  geoserver: '{{servicesDir}}/geoserver/start.jar',
}

export const DEFAULT_JAVA_PATH = '{{servicesDir}}/runtime/jdk8/bin/java.exe'

export function createDefaultServicesConfig(): ServicesConfig {
  const services = {} as Record<ServiceId, ServiceConfigEntry>

  for (const id of SERVICE_IDS) {
    const base: ServiceConfigEntry = {
      enabled: true,
      mode: DEFAULT_MODES[id],
      host: '127.0.0.1',
      port: DEFAULT_PORTS[id],
      executable: DEFAULT_EXECUTABLES[id],
      args: [],
      healthPath: DEFAULT_HEALTH_PATH[id],
    }

    if (id === 'ruoyi' || id === 'geoserver') {
      base.javaPath = DEFAULT_JAVA_PATH
    }

    if (id === 'ruoyi') {
      // Spring Boot 默认监听 0.0.0.0，必须显式绑定回环，否则带默认账号的业务后端会暴露到局域网；
      // SQLite 库文件与上传目录都落在用户数据目录，安装到 Program Files 时同样可写
      base.args = [
        '--server.port={{port}}',
        '--server.address={{host}}',
        '--gis.db.path={{dataDir}}/data/ruoyi/gis.db',
        '--ruoyi.profile={{dataDir}}/data/ruoyi/uploadPath',
      ]
    }

    if (id === 'geoserver') {
      base.cwd = '{{servicesDir}}/geoserver'
      base.args = [
        '-DGEOSERVER_DATA_DIR={{dataDir}}/data/geoserver/data_dir',
        '-Djetty.host={{host}}',
        '-Djetty.http.port={{port}}',
      ]
    }

    services[id] = base
  }

  return { schemaVersion: CONFIG_SCHEMA_VERSION, services }
}

export function createDefaultAppConfig(defaultDataDir: string): AppConfig {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    window: { width: 1360, height: 880, maximized: false },
    behavior: {
      onClose: 'tray',
      // 打开应用即全量拉起后端，用户不需要手动点启动
      startServicesOnLaunch: true,
      // 服务异常退出时有限次自动重启，避免用户面对“莫名其妙不可用”
      autoRestartOnCrash: true,
    },
    appearance: { theme: 'light' },
    dataDir: defaultDataDir,
  }
}
