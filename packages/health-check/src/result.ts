import type { HealthCheckCode, HealthCheckResult, HealthLevel } from '@gis/shared'

export const DEFAULT_HEALTH_TIMEOUT = 3000

export function makeHealthResult(input: {
  ok: boolean
  reachable?: boolean
  level: HealthLevel
  latencyMs: number
  detail: string
  code: HealthCheckCode
}): HealthCheckResult {
  return {
    ok: input.ok,
    reachable: input.reachable ?? input.ok,
    level: input.level,
    latencyMs: Math.round(input.latencyMs),
    checkedAt: new Date().toISOString(),
    detail: input.detail,
    code: input.code,
  }
}

export function timeoutResult(
  level: HealthLevel,
  timeoutMs: number,
  detail = `连接超时（${timeoutMs}ms）`
): HealthCheckResult {
  return makeHealthResult({
    ok: false,
    reachable: false,
    level,
    latencyMs: timeoutMs,
    detail,
    code: 'timeout',
  })
}

export function refusedResult(
  level: HealthLevel,
  latencyMs: number,
  detail = '端口未监听，服务未启动'
): HealthCheckResult {
  return makeHealthResult({
    ok: false,
    reachable: false,
    level,
    latencyMs,
    detail,
    code: 'refused',
  })
}
