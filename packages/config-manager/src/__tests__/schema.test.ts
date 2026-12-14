import { describe, expect, it } from 'vitest'
import { createDefaultServicesConfig } from '../defaults'
import { validateServicesConfig } from '../schema'

describe('服务配置校验', () => {
  it('默认配置通过校验', () => {
    expect(validateServicesConfig(createDefaultServicesConfig())).toEqual([])
  })

  it('端口非法时报错', () => {
    const config = createDefaultServicesConfig()
    config.services.ruoyi.port = 80
    const issues = validateServicesConfig(config)
    expect(issues.some((i) => i.path === 'services.ruoyi.port')).toBe(true)
  })

  it('模式非法时报错', () => {
    const config = createDefaultServicesConfig()
    // @ts-expect-error 故意写入非法值
    config.services.geoserver.mode = 'auto'
    const issues = validateServicesConfig(config)
    expect(issues.some((i) => i.path === 'services.geoserver.mode')).toBe(true)
  })

  it('同一主机下端口重复时报错', () => {
    const config = createDefaultServicesConfig()
    config.services.geoserver.port = config.services.ruoyi.port
    const issues = validateServicesConfig(config)
    expect(issues.some((i) => i.message.includes('相同端口'))).toBe(true)
  })

  it('已禁用的服务不参与端口冲突检查', () => {
    const config = createDefaultServicesConfig()
    config.services.geoserver.port = config.services.ruoyi.port
    config.services.geoserver.mode = 'disabled'
    const issues = validateServicesConfig(config)
    expect(issues.some((i) => i.message.includes('相同端口'))).toBe(false)
  })

  it('managed 模式缺少可执行文件是合法状态（表示未安装）', () => {
    const config = createDefaultServicesConfig()
    config.services.ruoyi.mode = 'managed'
    config.services.ruoyi.executable = ''
    expect(validateServicesConfig(config)).toEqual([])
  })

  it('默认配置使用随包路径占位符而非机器绝对路径', () => {
    const config = createDefaultServicesConfig()
    expect(config.services.ruoyi.executable).toContain('{{servicesDir}}')
    expect(config.services.geoserver.javaPath).toContain('{{servicesDir}}')
    expect(config.services.ruoyi.executable).not.toMatch(/^[A-Za-z]:\\/)
  })

  it('SQLite 版默认配置不再包含 mysql / redis，ruoyi 带库文件路径', () => {
    const config = createDefaultServicesConfig()
    expect(Object.keys(config.services).sort()).toEqual(['geoserver', 'ruoyi'])
    expect(config.services.ruoyi.args).toContain('--gis.db.path={{dataDir}}/data/ruoyi/gis.db')
  })

  it('启动参数必须是字符串数组', () => {
    const config = createDefaultServicesConfig()
    // @ts-expect-error 故意写入非法值
    config.services.ruoyi.args = '--server.port=18080'
    const issues = validateServicesConfig(config)
    expect(issues.some((i) => i.path === 'services.ruoyi.args')).toBe(true)
  })

  it('缺少服务节点时报错', () => {
    const issues = validateServicesConfig({ schemaVersion: 1, services: {} })
    expect(issues.filter((i) => i.message === '缺少服务配置')).toHaveLength(2)
  })
})
