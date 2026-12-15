import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common'
import { ApiException } from '../../common/api-exception.filter'
import { MAP_WORKSPACE, MapService } from './map.service'
import type { MapLayerInfo, PublishResult } from './map.types'

/**
 * 地图模块接口：
 *   GET  /api/v1/map/layers   已发布的栅格图层（从 GIS 的 REST 读取，刷新页面也能恢复）
 *   POST /api/v1/map/publish  { dir } → 扫描该目录下的 .tif/.tiff 并发布，返回图层描述
 */
@Controller('map')
export class MapController {
  constructor(private readonly map: MapService) {}

  @Get('layers')
  async layers(): Promise<{ workspace: string; layers: MapLayerInfo[] }> {
    return { workspace: MAP_WORKSPACE, layers: await this.map.listLayers() }
  }

  @Post('publish')
  @HttpCode(200)
  async publish(@Body() body: unknown): Promise<PublishResult> {
    const dir = (body as { dir?: unknown } | null)?.dir
    if (typeof dir !== 'string') {
      throw new ApiException(400, 'BAD_REQUEST', '请求体需要 { dir: "<GeoTIFF 所在目录>" }')
    }
    return this.map.publishDirectory(dir)
  }
}
