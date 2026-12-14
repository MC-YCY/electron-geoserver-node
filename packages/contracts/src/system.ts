import { z } from 'zod'

/** 受管服务：core（本进程）/ gis（geoserver-ts）/ ai（Python sidecar） */
export const ServiceIdSchema = z.enum(['core', 'gis', 'ai'])
export type ServiceId = z.infer<typeof ServiceIdSchema>

/** 服务健康状态，与壳侧 ServiceManager 的状态机语义一致 */
export const ServiceStateSchema = z.enum([
  'stopped',
  'starting',
  'running',
  'degraded',
  'failed',
  'not-installed',
  'port-conflict',
])
export type ServiceState = z.infer<typeof ServiceStateSchema>

export const DependencyHealthSchema = z.object({
  id: ServiceIdSchema,
  state: ServiceStateSchema,
  /** 实际探测到的地址（未启动时为空） */
  url: z.string().optional(),
  /** 可达但不健康时的补充说明 */
  message: z.string().optional(),
})
export type DependencyHealth = z.infer<typeof DependencyHealthSchema>

/**
 * `GET /api/v1/system/health`
 *
 * 只报真实探测结果：db 打不开就是 ok=false，不假装 ready。
 */
export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  uptimeSec: z.number().int().nonnegative(),
  db: z.object({ ok: z.boolean(), path: z.string(), message: z.string().optional() }),
  dependencies: z.array(DependencyHealthSchema),
})
export type HealthResponse = z.infer<typeof HealthResponseSchema>

/** `GET /api/v1/system/settings` —— 本地单机设置（操作人等） */
export const SettingsSchema = z.object({
  operatorName: z.string().max(64),
  theme: z.string().max(32).optional(),
})
export type Settings = z.infer<typeof SettingsSchema>
