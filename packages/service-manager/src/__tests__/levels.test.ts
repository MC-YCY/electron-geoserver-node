import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDefaultServicesConfig } from '@gis/config-manager'
import type { AppLogger } from '@gis/log-manager'
import { ServiceManager } from '../supervisor'

const logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
} as unknown as AppLogger

describe('ServiceManager start levels', () => {
  it('只剩业务服务：RuoYi 与 GeoServer 同层并行启动', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gis-levels-'))
    const manager = new ServiceManager({
      config: createDefaultServicesConfig(),
      logger,
      logDir: path.join(root, 'logs'),
      dataDir: path.join(root, 'data'),
      servicesDir: path.join(root, 'services'),
      appRoot: root,
    })

    expect(manager.getLevels()).toEqual([['ruoyi', 'geoserver']])
  })
})
