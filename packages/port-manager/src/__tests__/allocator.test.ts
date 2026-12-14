import { describe, expect, it } from 'vitest'
import { allocatePort, isValidPort, validatePortRange } from '../allocator'

const taken = new Set([3306, 3307])

const isAvailable = async (port: number): Promise<boolean> => !taken.has(port)

describe('端口分配', () => {
  it('首选端口空闲时保持不变', async () => {
    const result = await allocatePort({
      preferred: 3400,
      range: { start: 3400, end: 3410 },
      isAvailable,
    })
    expect(result).toEqual({ port: 3400, changed: false, tried: [3400] })
  })

  it('首选端口被占用时在范围内寻找下一个', async () => {
    const result = await allocatePort({
      preferred: 3306,
      range: { start: 3306, end: 3312 },
      isAvailable,
    })
    expect(result?.port).toBe(3308)
    expect(result?.changed).toBe(true)
  })

  it('已被其他服务预留的端口不会被重复分配', async () => {
    const result = await allocatePort({
      preferred: 3400,
      range: { start: 3400, end: 3402 },
      reserved: [3400],
      isAvailable: async () => true,
    })
    expect(result?.port).toBe(3401)
  })

  it('范围内无可用端口时返回 null，由调用方报 port-conflict', async () => {
    const result = await allocatePort({
      preferred: 3306,
      range: { start: 3306, end: 3307 },
      isAvailable,
    })
    expect(result).toBeNull()
  })

  it('首选端口不在范围内时直接从范围起点找', async () => {
    const result = await allocatePort({
      preferred: 80,
      range: { start: 3500, end: 3502 },
      isAvailable,
    })
    expect(result?.port).toBe(3500)
    expect(result?.tried[0]).toBe(3500)
  })

  it('端口合法性校验', () => {
    expect(isValidPort(3306)).toBe(true)
    expect(isValidPort(80)).toBe(false)
    expect(isValidPort(70000)).toBe(false)
    expect(isValidPort(3306.5)).toBe(false)
    expect(validatePortRange({ start: 3000, end: 4000 })).toBe(true)
    expect(validatePortRange({ start: 4000, end: 3000 })).toBe(false)
  })
})
