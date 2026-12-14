import { describe, expect, it } from 'vitest'
import {
  canStart,
  canStop,
  canTransition,
  dependencySatisfied,
  isBusy,
  transition,
} from '../state-machine'

describe('服务状态机', () => {
  it('拒绝 stopped 直接跳到 running', () => {
    expect(canTransition('stopped', 'running')).toBe(false)
    expect(() => transition('stopped', 'running')).toThrow(/非法状态迁移/)
  })

  it('允许正常的启动链路', () => {
    expect(canTransition('stopped', 'starting')).toBe(true)
    expect(canTransition('starting', 'running')).toBe(true)
    expect(transition('starting', 'running')).toBe('running')
  })

  it('允许运行中进入降级与失败', () => {
    expect(canTransition('running', 'degraded')).toBe(true)
    expect(canTransition('running', 'failed')).toBe(true)
    expect(canTransition('running', 'port-conflict')).toBe(true)
  })

  it('停止中只能收敛到 stopped 或 failed', () => {
    expect(canTransition('stopping', 'stopped')).toBe(true)
    expect(canTransition('stopping', 'failed')).toBe(true)
    expect(canTransition('stopping', 'running')).toBe(false)
  })

  it('启动条件覆盖可恢复状态', () => {
    expect(canStart('stopped')).toBe(true)
    expect(canStart('failed')).toBe(true)
    expect(canStart('running')).toBe(false)
    expect(canStart('starting')).toBe(false)
  })

  it('停止条件只包含运行相关状态', () => {
    expect(canStop('running')).toBe(true)
    expect(canStop('degraded')).toBe(true)
    expect(canStop('stopped')).toBe(false)
  })

  it('忙碌状态判定', () => {
    expect(isBusy('starting')).toBe(true)
    expect(isBusy('stopping')).toBe(true)
    expect(isBusy('running')).toBe(false)
  })

  it('依赖就绪判定', () => {
    expect(dependencySatisfied('running')).toBe(true)
    expect(dependencySatisfied('degraded')).toBe(true)
    expect(dependencySatisfied('stopped')).toBe(false)
  })
})
