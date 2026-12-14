import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ActionResult, ServiceId } from '@gis/shared'
import type { AppLogger } from '@gis/log-manager'

export type ServiceAuditAction = 'start' | 'stop' | 'restart' | 'startAll' | 'stopAll'
export type ServiceAuditSource = 'ui' | 'autostart' | 'tray' | 'selftest' | 'system'

export interface ServiceAuditEntry {
  at: string
  /** 当前操作系统用户（谁） */
  user: string
  action: ServiceAuditAction
  serviceId: ServiceId | null
  source: ServiceAuditSource
  ok: boolean
  code: string | null
  message: string | null
}

export type AuditServiceOperation = (
  action: ServiceAuditAction,
  serviceId: ServiceId | null,
  source: ServiceAuditSource,
  result: ActionResult
) => void

/**
 * 服务操作审计：追加写入 userdata/logs/audit.log（JSONL），
 * 同时写 desktop.log。凭据/密码不会进入审计内容。
 */
export function createServiceAudit(logDir: string, logger: AppLogger): AuditServiceOperation {
  const file = path.join(logDir, 'audit.log')
  let user = 'unknown'
  try {
    user = os.userInfo().username
  } catch {
    // 某些受限环境拿不到用户名，保留 unknown
  }

  return (action, serviceId, source, result) => {
    const entry: ServiceAuditEntry = {
      at: new Date().toISOString(),
      user,
      action,
      serviceId,
      source,
      ok: result.ok,
      code: result.code ?? null,
      message: result.message ?? null,
    }
    try {
      fs.mkdirSync(logDir, { recursive: true })
      fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8')
    } catch (error) {
      logger.warn('desktop', 'audit.write-failed', (error as Error).message, {
        action,
        serviceId,
      })
    }
    logger.info('desktop', 'audit.service', `${entry.user} ${action} ${serviceId ?? 'all'}`, {
      ...entry,
    })
  }
}
