import type { ServiceStatus } from '@gis/shared'

/**
 * 合法状态迁移表（方案 §4.1）。
 * 目的不是穷举所有可能，而是拦住「stopped 直接跳 running」这类会伪造状态的路径。
 */
const TRANSITIONS: Record<ServiceStatus, ServiceStatus[]> = {
  unknown: [
    'not-installed',
    'not-initialized',
    'stopped',
    'checking',
    'starting',
    'running',
    'degraded',
    'failed',
    'port-conflict',
  ],
  'not-installed': ['stopped', 'starting', 'checking', 'failed', 'not-initialized'],
  'not-initialized': ['stopped', 'starting', 'checking', 'failed', 'not-installed'],
  stopped: ['checking', 'starting', 'port-conflict', 'not-installed', 'failed', 'degraded'],
  checking: ['running', 'degraded', 'stopped', 'failed', 'port-conflict', 'not-installed'],
  starting: ['running', 'degraded', 'failed', 'stopped', 'port-conflict', 'stopping'],
  running: ['checking', 'degraded', 'stopping', 'failed', 'port-conflict', 'stopped'],
  degraded: ['running', 'checking', 'stopping', 'failed', 'stopped', 'port-conflict'],
  stopping: ['stopped', 'failed'],
  failed: ['starting', 'checking', 'stopped', 'not-installed'],
  'port-conflict': ['starting', 'checking', 'stopped', 'failed'],
}

export function canTransition(from: ServiceStatus, to: ServiceStatus): boolean {
  if (from === to) return true
  return TRANSITIONS[from]?.includes(to) ?? false
}

export class InvalidTransitionError extends Error {
  constructor(from: ServiceStatus, to: ServiceStatus) {
    super(`非法状态迁移：${from} → ${to}`)
    this.name = 'InvalidTransitionError'
  }
}

/** 校验并返回目标状态；非法迁移直接抛错，避免静默污染状态 */
export function transition(from: ServiceStatus, to: ServiceStatus): ServiceStatus {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to)
  return to
}

/** 可以接受启动操作的状态 */
export function canStart(status: ServiceStatus): boolean {
  return (
    status === 'stopped' ||
    status === 'failed' ||
    status === 'not-initialized' ||
    status === 'degraded' ||
    status === 'port-conflict' ||
    status === 'unknown'
  )
}

/** 可以接受停止操作的状态 */
export function canStop(status: ServiceStatus): boolean {
  return status === 'running' || status === 'degraded' || status === 'starting'
}

/** 正在执行生命周期的状态，禁止并发操作 */
export function isBusy(status: ServiceStatus): boolean {
  return status === 'starting' || status === 'stopping'
}

/** 依赖是否满足启动条件 */
export function dependencySatisfied(status: ServiceStatus): boolean {
  return status === 'running' || status === 'degraded'
}
