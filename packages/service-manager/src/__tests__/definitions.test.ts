import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { buildDefinitions, expandArgs, expandPath } from '../definitions'
import { createDefaultServicesConfig } from '@gis/config-manager'

const PATHS = {
  servicesDir: 'C:\\app\\services',
  dataDir: 'C:\\app\\userdata',
  appRoot: 'C:\\app',
}

const norm = (value: string): string => path.normalize(value)

describe('启动参数占位符替换', () => {
  it('替换已知占位符，保留未知占位符原样', () => {
    const args = expandArgs(
      ['-jar', 'app.jar', '--server.port={{port}}', '--home={{ dataDir }}', '--x={{unknown}}'],
      { port: 18080, dataDir: 'C:\\data' }
    )
    expect(args).toEqual([
      '-jar',
      'app.jar',
      '--server.port=18080',
      '--home=C:\\data',
      '--x={{unknown}}',
    ])
  })

  it('值为 undefined 时保留占位符，便于暴露配置缺失', () => {
    expect(expandArgs(['--port={{port}}'], { port: undefined })).toEqual(['--port={{port}}'])
  })

  it('路径字段展开后规范化为系统分隔符', () => {
    expect(expandPath('{{servicesDir}}/java/gis-service.jar', { servicesDir: 'C:\\app\\services' })).toBe(
      norm('C:\\app\\services/java/gis-service.jar')
    )
  })
})

describe('服务定义构建', () => {
  it('默认配置指向随包 services 目录，不写死机器绝对路径', () => {
    const definitions = buildDefinitions(createDefaultServicesConfig(), { paths: PATHS })
    const ruoyi = definitions.find((d) => d.id === 'ruoyi')

    expect(ruoyi?.mode).toBe('managed')
    expect(ruoyi?.command).toBe(norm('C:\\app\\services/runtime/jdk8/bin/java.exe'))
    // 定义里保留占位符，真正展开发生在 spawn 前（配置可读、可迁移）
    expect(ruoyi?.args[0]).toBe('-jar')
    expect(ruoyi?.args[1]).toBe(norm('C:\\app\\services/java/gis-service.jar'))

    const expanded = expandArgs(ruoyi?.args ?? [], {
      port: 19000,
      host: '127.0.0.1',
      servicesDir: PATHS.servicesDir,
      dataDir: PATHS.dataDir,
    })
    // args 只做占位符替换，不做分隔符规范化（argv 中正反斜杠均可用）
    expect(expanded).toContain('--server.port=19000')
    expect(expanded).toContain(`--gis.db.path=${PATHS.dataDir}/data/ruoyi/gis.db`)
  })

  it('.jar 服务用私有 JDK 启动，工作目录一并展开', () => {
    const definitions = buildDefinitions(createDefaultServicesConfig(), { paths: PATHS })
    const geoserver = definitions.find((d) => d.id === 'geoserver')

    expect(geoserver?.command).toBe(norm('C:\\app\\services/runtime/jdk8/bin/java.exe'))
    expect(geoserver?.args[0]).toBe('-jar')
    expect(geoserver?.args[1]).toBe(norm('C:\\app\\services/geoserver/start.jar'))
    expect(geoserver?.cwd).toBe(norm('C:\\app\\services/geoserver'))
    expect(geoserver?.args.some((arg) => arg.startsWith('-DGEOSERVER_DATA_DIR='))).toBe(true)
  })

  it('显式配置的绝对路径优先于默认值', () => {
    const config = createDefaultServicesConfig()
    config.services.ruoyi.executable = 'C:\\other\\gis-service.jar'
    config.services.ruoyi.javaPath = 'C:\\other\\jre\\bin\\java.exe'

    const ruoyi = buildDefinitions(config, { paths: PATHS }).find((d) => d.id === 'ruoyi')
    expect(ruoyi?.command).toBe(norm('C:\\other\\jre\\bin\\java.exe'))
    expect(ruoyi?.args[1]).toBe(norm('C:\\other\\gis-service.jar'))
  })

  it('external 模式不产生启动命令', () => {
    const config = createDefaultServicesConfig()
    config.services.geoserver.mode = 'external'

    const geoserver = buildDefinitions(config, { paths: PATHS }).find((d) => d.id === 'geoserver')
    expect(geoserver?.command).toBeNull()
    expect(geoserver?.installed).toBe(true)
  })

  it('依赖关系来自静态元信息', () => {
    const definitions = buildDefinitions(createDefaultServicesConfig(), { paths: PATHS })
    expect(definitions.find((d) => d.id === 'ruoyi')?.dependencies).toEqual([])
    expect(definitions.find((d) => d.id === 'geoserver')?.dependencies).toEqual([])
  })

  it('两个业务服务都是进入业务模块前的必需服务', () => {
    const definitions = buildDefinitions(createDefaultServicesConfig(), { paths: PATHS })
    const required = definitions
      .filter((d) => d.required)
      .map((d) => d.id)
      .sort()

    expect(required).toEqual(['geoserver', 'ruoyi'])
  })

  it('文件不存在时标记未安装而不是抛错', () => {
    const config = createDefaultServicesConfig()
    config.services.ruoyi.executable = 'Z:\\missing\\gis-service.jar'

    const ruoyi = buildDefinitions(config, { paths: PATHS }).find((d) => d.id === 'ruoyi')
    expect(ruoyi?.installed).toBe(false)
    expect(ruoyi?.installHint).toContain('JAR 不存在')
  })
})
