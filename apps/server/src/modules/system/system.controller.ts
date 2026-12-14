import { Controller, Get, Inject } from '@nestjs/common'
import type { DependencyHealth, HealthResponse } from '../../common/contracts'
import { CORE_CONFIG, type CoreConfig } from '../../common/core-config'
import { DatabaseService } from '../../db/database.service'

const STARTED_AT = Date.now()

@Controller('system')
export class SystemController {
  constructor(
    @Inject(CORE_CONFIG) private readonly config: CoreConfig,
    private readonly database: DatabaseService,
  ) {}

  /**
   * 自身健康 + 依赖状态。
   *
   * 只报真实情况：数据库探针失败就是 `ok:false`，依赖未就绪就如实标注，
   * 不伪装 ready —— 壳侧服务控制台展示的就是这个结果。
   */
  @Get('health')
  health(): HealthResponse {
    // P4/P5 起由 ServiceManager 注入真实探测结果；当前阶段明确标注"未接入"
    const dependencies: DependencyHealth[] = [
      { id: 'gis', state: 'stopped', message: 'GIS 引擎尚未接入编排（P4）' },
      { id: 'ai', state: 'not-installed', message: 'AI 模型未就绪，服务默认停用' },
    ]
    const dbCheck = this.database.ping()
    const db: HealthResponse['db'] = {
      ok: dbCheck.ok,
      path: this.database.path,
      ...(dbCheck.message ? { message: dbCheck.message } : {}),
    }
    const healthy = db.ok && dependencies.every((d) => d.state === 'running' || d.state === 'not-installed')
    return {
      status: healthy ? 'ok' : 'degraded',
      version: this.config.version,
      uptimeSec: Math.floor((Date.now() - STARTED_AT) / 1000),
      db,
      dependencies,
    }
  }
}
