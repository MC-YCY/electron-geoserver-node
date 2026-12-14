import path from 'node:path'
import type { AppConfig, ConfigSnapshot, ServiceId, ServicesConfig } from '@gis/shared'
import {
  CONFIG_SCHEMA_VERSION,
  createDefaultAppConfig,
  createDefaultServicesConfig,
} from './defaults'
import { validateServicesConfig, type ValidationIssue } from './schema'
import { backupFile, ensureDir, readJson, writeJsonAtomic } from './storage'

export interface ConfigManagerOptions {
  configDir: string
  dataDir: string
  onWarn?: (message: string) => void
}

/**
 * 配置单一事实来源（方案 §5.3 / §11）。
 * 所有服务启动参数都从这里派生，禁止页面或单个服务自行推导端口。
 */
export class ConfigManager {
  private appConfig: AppConfig
  private servicesConfig: ServicesConfig
  private readonly configDir: string
  private dataDir: string
  private readonly onWarn: (message: string) => void

  constructor(options: ConfigManagerOptions) {
    this.configDir = options.configDir
    this.dataDir = options.dataDir
    this.onWarn = options.onWarn ?? (() => {})
    this.appConfig = createDefaultAppConfig(options.dataDir)
    this.servicesConfig = createDefaultServicesConfig()
  }

  get appConfigPath(): string {
    return path.join(this.configDir, 'app.config.json')
  }

  get servicesConfigPath(): string {
    return path.join(this.configDir, 'services.config.json')
  }

  get dataDirectory(): string {
    return this.dataDir
  }

  async init(): Promise<void> {
    await ensureDir(this.configDir)

    const loadedApp = await readJson<AppConfig>(this.appConfigPath)
    if (loadedApp) {
      this.appConfig = this.migrateApp(loadedApp)
      if (this.appConfig.dataDir) this.dataDir = this.appConfig.dataDir
    } else {
      await writeJsonAtomic(this.appConfigPath, this.appConfig)
    }

    const loadedServices = await readJson<ServicesConfig>(this.servicesConfigPath)
    if (loadedServices) {
      const issues = validateServicesConfig(loadedServices)
      if (issues.length > 0) {
        const backup = await backupFile(this.servicesConfigPath)
        this.onWarn(
          `services.config.json 校验未通过（${issues
            .map((i) => `${i.path}: ${i.message}`)
            .join('; ')}），已备份为 ${backup ?? '（备份失败）'} 并回退默认配置`
        )
        this.servicesConfig = createDefaultServicesConfig()
        await writeJsonAtomic(this.servicesConfigPath, this.servicesConfig)
      } else {
        const migrated = this.migrateServices(loadedServices)
        this.servicesConfig = migrated.config
        // 迁移结果需要落盘：否则旧文件里的 mysql/redis 节点会一直残留
        if (migrated.changed) {
          await writeJsonAtomic(this.servicesConfigPath, this.servicesConfig)
        }
      }
    } else {
      await writeJsonAtomic(this.servicesConfigPath, this.servicesConfig)
    }
  }

  private migrateApp(input: AppConfig): AppConfig {
    const next = { ...input }
    if (next.schemaVersion !== CONFIG_SCHEMA_VERSION) {
      this.onWarn(
        `app.config.json schemaVersion ${next.schemaVersion} → ${CONFIG_SCHEMA_VERSION}，已按默认值补齐缺失字段`
      )
    }
    const defaults = createDefaultAppConfig(this.dataDir)
    next.schemaVersion = CONFIG_SCHEMA_VERSION
    next.window = { ...defaults.window, ...next.window }
    next.behavior = { ...defaults.behavior, ...next.behavior }
    next.appearance = { ...defaults.appearance, ...next.appearance }
    return next
  }

  /**
   * 旧配置迁移：升级 schemaVersion、丢弃已下线的服务（mysql/redis），
   * 并给 ruoyi 补上 SQLite 库路径等新增启动参数。
   * 返回 changed 供调用方决定是否回写文件。
   */
  private migrateServices(input: ServicesConfig): {
    config: ServicesConfig
    changed: boolean
  } {
    const defaults = createDefaultServicesConfig()
    const ids = Object.keys(defaults.services) as ServiceId[]
    const legacy = Object.keys((input.services ?? {}) as Record<string, unknown>).filter(
      (id) => !(ids as string[]).includes(id)
    )
    const merged: ServicesConfig = {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      services: { ...defaults.services },
    }
    let argsChanged = false

    for (const id of ids) {
      merged.services[id] = { ...defaults.services[id], ...input.services?.[id] }
      if (id !== 'ruoyi') continue
      // 旧配置只带端口/地址参数，缺 db 路径与上传目录，按 key 补齐而不覆盖用户自定义值
      const args = [...(merged.services[id].args ?? [])]
      for (const arg of defaults.services[id].args ?? []) {
        if (!arg.includes('=')) continue
        const key = arg.slice(0, arg.indexOf('=') + 1)
        if (!args.some((current) => current.startsWith(key))) {
          args.push(arg)
          argsChanged = true
        }
      }
      merged.services[id].args = args
    }

    if (legacy.length > 0) {
      this.onWarn(`已从服务配置中移除下线服务：${legacy.join('、')}`)
    }
    if (input.schemaVersion !== CONFIG_SCHEMA_VERSION) {
      this.onWarn(
        `services.config.json schemaVersion ${input.schemaVersion} → ${CONFIG_SCHEMA_VERSION}，已按默认值补齐缺失字段`
      )
    }

    return {
      config: merged,
      changed:
        input.schemaVersion !== CONFIG_SCHEMA_VERSION || legacy.length > 0 || argsChanged,
    }
  }

  getApp(): AppConfig {
    return this.appConfig
  }

  getServices(): ServicesConfig {
    return this.servicesConfig
  }

  snapshot(): ConfigSnapshot {
    return {
      app: this.appConfig,
      services: this.servicesConfig,
      configPath: this.appConfigPath,
      servicesConfigPath: this.servicesConfigPath,
      dataDir: this.dataDir,
    }
  }

  async updateServices(
    next: ServicesConfig
  ): Promise<{ ok: boolean; issues: ValidationIssue[] }> {
    const issues = validateServicesConfig(next)
    if (issues.length > 0) return { ok: false, issues }
    await backupFile(this.servicesConfigPath)
    this.servicesConfig = { ...next, schemaVersion: CONFIG_SCHEMA_VERSION }
    await writeJsonAtomic(this.servicesConfigPath, this.servicesConfig)
    return { ok: true, issues: [] }
  }

  async updateApp(patch: Partial<AppConfig>): Promise<void> {
    await backupFile(this.appConfigPath)
    this.appConfig = { ...this.appConfig, ...patch, schemaVersion: CONFIG_SCHEMA_VERSION }
    if (patch.dataDir) this.dataDir = patch.dataDir
    await writeJsonAtomic(this.appConfigPath, this.appConfig)
  }

  /** 解析服务数据目录：相对路径统一落在用户数据目录下，禁止逃逸 */
  resolveServiceDataDir(relative: string | undefined, fallback: string): string {
    if (!relative) return path.join(this.dataDir, 'data', fallback)
    if (path.isAbsolute(relative)) return path.normalize(relative)
    const resolved = path.resolve(this.dataDir, relative)
    const base = path.resolve(this.dataDir)
    if (!resolved.startsWith(base + path.sep) && resolved !== base) {
      this.onWarn(`拒绝越界的服务数据目录：${relative}`)
      return path.join(this.dataDir, 'data', fallback)
    }
    return resolved
  }
}
