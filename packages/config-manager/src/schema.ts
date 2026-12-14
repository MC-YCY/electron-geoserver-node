import type { ServiceId, ServicesConfig } from '@gis/shared'
import { SERVICE_IDS } from '@gis/shared'
import { isValidPort } from '@gis/port-manager'

export interface ValidationIssue {
  path: string
  message: string
}

const MODES = new Set(['managed', 'external', 'disabled'])

/** 校验服务配置。返回空数组表示通过。 */
export function validateServicesConfig(input: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (typeof input !== 'object' || input === null) {
    return [{ path: 'services', message: '配置必须是对象' }]
  }
  const config = input as Partial<ServicesConfig>
  if (typeof config.schemaVersion !== 'number') {
    issues.push({ path: 'schemaVersion', message: '缺少 schemaVersion' })
  }
  const services = config.services
  if (typeof services !== 'object' || services === null) {
    return [...issues, { path: 'services', message: '缺少 services 节点' }]
  }

  for (const id of SERVICE_IDS) {
    const entry = (services as Record<string, unknown>)[id] as
      | Record<string, unknown>
      | undefined
    if (!entry) {
      issues.push({ path: `services.${id}`, message: '缺少服务配置' })
      continue
    }
    if (typeof entry.enabled !== 'boolean') {
      issues.push({ path: `services.${id}.enabled`, message: '必须是布尔值' })
    }
    if (typeof entry.mode !== 'string' || !MODES.has(entry.mode)) {
      issues.push({
        path: `services.${id}.mode`,
        message: '必须是 managed / external / disabled',
      })
    }
    if (typeof entry.host !== 'string' || entry.host.length === 0) {
      issues.push({ path: `services.${id}.host`, message: '不能为空' })
    } else if (!/^[A-Za-z0-9.:\-[\]]+$/.test(entry.host)) {
      issues.push({ path: `services.${id}.host`, message: '包含非法字符' })
    }
    if (typeof entry.port !== 'number' || !isValidPort(entry.port)) {
      issues.push({ path: `services.${id}.port`, message: '端口必须是 1024-65535 的整数' })
    }
    if (entry.executable !== undefined && typeof entry.executable !== 'string') {
      issues.push({ path: `services.${id}.executable`, message: '必须是字符串' })
    }
    if (entry.args !== undefined) {
      if (!Array.isArray(entry.args) || entry.args.some((a) => typeof a !== 'string')) {
        issues.push({ path: `services.${id}.args`, message: '必须是字符串数组' })
      }
    }
    // 注意：managed 模式允许 executable 为空。
    // 「未安装」是合法状态（对应 not-installed），不应阻塞配置保存。
  }

  // 同一 host 下端口不得重复
  const seen = new Map<string, ServiceId>()
  for (const id of SERVICE_IDS) {
    const entry = (services as Record<string, ServicesConfig['services'][ServiceId]>)[id]
    if (!entry || entry.mode === 'disabled') continue
    const key = `${entry.host}:${entry.port}`
    const prev = seen.get(key)
    if (prev) {
      issues.push({
        path: `services.${id}.port`,
        message: `与 ${prev} 使用了相同端口 ${entry.port}`,
      })
    } else {
      seen.set(key, id)
    }
  }

  return issues
}
