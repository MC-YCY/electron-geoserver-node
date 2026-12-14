import { describe, expect, it } from 'vitest'
import { decodeLogBuffer, detectLevel, detectTimestamp, filterLines } from '../reader'

describe('日志字节解码', () => {
  it('优先按 UTF-8 解码', () => {
    expect(decodeLogBuffer(Buffer.from('中文日志', 'utf8'))).toBe('中文日志')
  })

  it('非法 UTF-8 时回退 GBK（Windows 服务默认代码页）', () => {
    // “中文” 的 GBK 编码：D6 D0 CE C4
    const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4])
    expect(decodeLogBuffer(gbk)).toBe('中文')
  })
})

describe('日志级别识别', () => {
  it('优先读取 JSON Lines 的 level 字段', () => {
    expect(detectLevel('{"timestamp":"2026-12-07T10:00:00Z","level":"error","message":"x"}')).toBe(
      'error'
    )
    expect(detectLevel('{"level":"warn"}')).toBe('warn')
  })

  it('退化为关键字识别', () => {
    expect(detectLevel('2026-12-07 10:00:00 ERROR 连接失败')).toBe('error')
    expect(detectLevel('2026-12-07 10:00:00 WARN 端口接近上限')).toBe('warn')
    expect(detectLevel('2026-12-07 10:00:00 INFO 启动完成')).toBe('info')
    expect(detectLevel('    at java.lang.Thread.run')).toBe('info')
  })

  it('JSON 解析失败时不抛异常', () => {
    expect(detectLevel('{broken json ERROR')).toBe('error')
  })
})

describe('日志时间戳提取', () => {
  it('识别常见格式', () => {
    expect(detectTimestamp('2026-12-07 10:00:00 INFO x')).toBeTruthy()
    expect(detectTimestamp('2026-12-07T10:00:00,123 INFO x')).toBeTruthy()
    expect(detectTimestamp('no timestamp here')).toBeNull()
  })
})

describe('日志过滤', () => {
  const lines = [
    '2026-12-07 10:00:00 INFO bootstrap',
    '2026-12-07 10:00:01 ERROR connection refused',
    '2026-12-07 10:00:02 WARN retry 1',
    '2026-12-07 10:00:03 ERROR retry failed',
  ]

  it('按级别过滤', () => {
    const result = filterLines(lines, { level: 'error' })
    expect(result.lines).toHaveLength(2)
    expect(result.totalMatched).toBe(2)
  })

  it('按关键字过滤（大小写不敏感）', () => {
    const result = filterLines(lines, { keyword: 'RETRY' })
    expect(result.lines).toHaveLength(2)
  })

  it('级别与关键字同时生效', () => {
    const result = filterLines(lines, { level: 'error', keyword: 'retry' })
    expect(result.lines).toHaveLength(1)
    expect(result.lines[0].text).toContain('retry failed')
  })

  it('超过 limit 时保留最新若干条', () => {
    const result = filterLines(lines, { limit: 2 })
    expect(result.lines).toHaveLength(2)
    expect(result.lines[1].text).toContain('retry failed')
    expect(result.totalMatched).toBe(4)
  })

  it('忽略空行', () => {
    const result = filterLines(['', '  ', 'INFO ok'], {})
    expect(result.lines).toHaveLength(1)
  })
})
