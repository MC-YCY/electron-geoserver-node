import fs from 'node:fs'
import path from 'node:path'
import type {
  ServiceConfigEntry,
  ServiceId,
  ServicesConfig,
  ServiceRunMode,
} from '@gis/shared'

export type HealthKind = 'http' | 'tcp'

export interface ServiceMeta {
  name: string
  description: string
  /** 是否为进入业务模块的前置条件：未就绪会阻塞启动闸门 */
  required: boolean
  dependencies: ServiceId[]
  /** 启动阶段：1 = 基础设施（MySQL/Redis），2 = 业务服务（并行启动，不互相等待） */
  startPhase: number
  healthKind: HealthKind
}

/** 服务静态元信息。端口、路径、模式全部来自配置，不在这里硬编码。 */
export const SERVICE_META: Record<ServiceId, ServiceMeta> = {
  ruoyi: {
    name: 'RuoYi 业务服务',
    description: 'RuoYi-Vue 3.8.9 后端 API，内置 SQLite 单文件数据库',
    required: true,
    dependencies: [],
    startPhase: 1,
    healthKind: 'http',
  },
  geoserver: {
    name: 'GeoServer',
    description: 'OGC 地图服务，独立 JRE 运行，data_dir 位于用户数据目录',
    // 地图服务是业务模块的依赖，未就绪时同样不允许进入业务模块
    required: true,
    dependencies: [],
    startPhase: 1,
    healthKind: 'http',
  },
}

export interface ServiceCredential {
  user?: string
  password?: string
}

export interface DefinitionPaths {
  /** 随包服务目录（services/），开发时为工程根目录下 */
  servicesDir: string
  /** 用户数据目录 */
  dataDir: string
  /** 程序根目录 */
  appRoot: string
}

export interface BuildDefinitionsContext {
  credentials?: Partial<Record<ServiceId, ServiceCredential>>
  paths: DefinitionPaths
}

export interface ServiceDefinition {
  id: ServiceId
  name: string
  description: string
  required: boolean
  mode: ServiceRunMode
  host: string
  port: number
  /** 实际执行的命令；external 模式为 null */
  command: string | null
  args: string[]
  cwd: string | null
  /** 命令或 JAR 是否存在 */
  installed: boolean
  installHint: string | null
  dependencies: ServiceId[]
  /** 启动阶段：同阶段服务并行启动 */
  startPhase: number
  healthKind: HealthKind
  healthPath: string | null
  credential: ServiceCredential
  startTimeoutMs: number
  stopTimeoutMs: number
  /** 展示用（已脱敏） */
  executableLabel: string | null
  /** 实际被 spawn 的可执行文件绝对路径；用于端口占用归属判定 */
  executableRealPath: string | null
}

export const DEFAULT_START_TIMEOUT_MS: Record<ServiceId, number> = {
  ruoyi: 120_000,
  geoserver: 180_000,
}

export const DEFAULT_STOP_TIMEOUT_MS = 15_000

/** 路径类字段先展开占位符并规范化分隔符 */
export function expandPath(
  value: string,
  context: Record<string, string | number | undefined>
): string {
  const expanded = expandArgs([value], context)[0]
  return path.normalize(expanded)
}

/** 把 {{port}} / {{host}} / {{dataDir}} 等占位符替换为运行时值 */
export function expandArgs(
  args: string[],
  context: Record<string, string | number | undefined>
): string[] {
  return args.map((arg) =>
    arg.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (match, key: string) => {
      const value = context[key]
      return value === undefined ? match : String(value)
    })
  )
}

function resolveCommand(
  entry: ServiceConfigEntry,
  context: Record<string, string | number | undefined>
): {
  command: string | null
  args: string[]
  installed: boolean
  hint: string | null
  label: string | null
  realPath: string | null
} {
  const rawExecutable = entry.executable?.trim() ?? ''
  const executable = rawExecutable.length > 0 ? expandPath(rawExecutable, context) : ''
  if (executable.length === 0) {
    return {
      command: null,
      args: [],
      installed: false,
      hint: '未配置可执行文件路径，请在「配置管理」中指定',
      label: null,
      realPath: null,
    }
  }

  const isJar = executable.toLowerCase().endsWith('.jar')
  if (isJar) {
    const rawJava = entry.javaPath?.trim()
    const javaPath = rawJava ? expandPath(rawJava, context) : 'java'
    const exists = fs.existsSync(executable)
    return {
      command: javaPath,
      args: ['-jar', executable, ...(entry.args ?? [])],
      installed: exists,
      hint: exists ? null : `JAR 不存在：${executable}`,
      label: `${javaPath} -jar ${path.basename(executable)}`,
      realPath: path.isAbsolute(javaPath) ? javaPath : null,
    }
  }

  const exists = path.isAbsolute(executable) ? fs.existsSync(executable) : true
  return {
    command: executable,
    args: [...(entry.args ?? [])],
    installed: exists,
    hint: exists ? null : `可执行文件不存在：${executable}`,
    label: executable,
    realPath: path.isAbsolute(executable) ? executable : null,
  }
}

export function buildDefinitions(
  config: ServicesConfig,
  context: BuildDefinitionsContext
): ServiceDefinition[] {
  const pathContext: Record<string, string | number | undefined> = {
    servicesDir: context.paths.servicesDir,
    dataDir: context.paths.dataDir,
    appRoot: context.paths.appRoot,
  }

  return (Object.keys(SERVICE_META) as ServiceId[]).map((id) => {
    const meta = SERVICE_META[id]
    const entry = config.services[id]
    const resolved =
      entry.mode === 'managed'
        ? resolveCommand(entry, pathContext)
        : { command: null, args: [], installed: true, hint: null, label: null, realPath: null }

    return {
      id,
      name: meta.name,
      description: meta.description,
      required: meta.required,
      mode: entry.mode,
      host: entry.host,
      port: entry.port,
      command: resolved.command,
      args: resolved.args,
      cwd: entry.cwd ? expandPath(entry.cwd, pathContext) : null,
      installed: resolved.installed,
      installHint: resolved.hint,
      dependencies: meta.dependencies,
      startPhase: meta.startPhase,
      healthKind: meta.healthKind,
      healthPath: entry.healthPath ?? null,
      credential: {
        user: entry.user ?? context.credentials?.[id]?.user,
        password: context.credentials?.[id]?.password,
      },
      startTimeoutMs: DEFAULT_START_TIMEOUT_MS[id],
      stopTimeoutMs: DEFAULT_STOP_TIMEOUT_MS,
      executableLabel: resolved.label,
      executableRealPath: resolved.realPath,
    }
  })
}

export function definitionMap(definitions: ServiceDefinition[]): Map<ServiceId, ServiceDefinition> {
  return new Map(definitions.map((definition) => [definition.id, definition]))
}
