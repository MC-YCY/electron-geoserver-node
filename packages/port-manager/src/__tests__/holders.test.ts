import { describe, expect, it } from 'vitest'
import { findListeningPids, parseNetstat, parseTasklistCsv } from '../holders'

const SAMPLE = `
活动连接

  协议  本地地址          外部地址        状态           PID
  TCP    0.0.0.0:3306           0.0.0.0:0              LISTENING       6628
  TCP    127.0.0.1:6379         0.0.0.0:0              LISTENING       3536
  TCP    127.0.0.1:18080        127.0.0.1:52000        ESTABLISHED     9001
  TCP    [::]:135               [::]:0                 LISTENING       1180
  UDP    0.0.0.0:5353           *:*                                    1234
`

describe('netstat 解析', () => {
  it('解析 IPv4 / IPv6 / UDP 行', () => {
    const rows = parseNetstat(SAMPLE)
    expect(rows).toHaveLength(5)
    expect(rows[0]).toMatchObject({ protocol: 'TCP', localAddress: '0.0.0.0', localPort: 3306, pid: 6628 })
    expect(rows[3]).toMatchObject({ localAddress: '[::]', localPort: 135, pid: 1180 })
    expect(rows[4]).toMatchObject({ protocol: 'UDP', localPort: 5353, pid: 1234, state: '' })
  })

  it('只把 TCP LISTENING 与 UDP 绑定算作端口占用', () => {
    const rows = parseNetstat(SAMPLE)
    expect(findListeningPids(rows, 3306)).toEqual([6628])
    expect(findListeningPids(rows, 6379)).toEqual([3536])
    // 18080 只有 ESTABLISHED，不构成本地监听
    expect(findListeningPids(rows, 18080)).toEqual([])
    expect(findListeningPids(rows, 5353)).toEqual([1234])
    expect(findListeningPids(rows, 9999)).toEqual([])
  })

  it('忽略空行与表头', () => {
    expect(parseNetstat('  \n协议  本地地址\n')).toEqual([])
  })
})

describe('tasklist CSV 解析', () => {
  it('解析进程名与 PID', () => {
    expect(parseTasklistCsv('"gis-service.exe","6628","Services","0","71,856 K"')).toEqual({
      name: 'gis-service.exe',
      pid: 6628,
    })
  })

  it('无法解析时返回 null', () => {
    expect(parseTasklistCsv('')).toBeNull()
    expect(parseTasklistCsv('"only-name"')).toBeNull()
  })
})
