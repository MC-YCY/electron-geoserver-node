import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common'
import { ApiException } from '../../common/api-exception.filter'
import { MAP_WORKSPACE, MapService } from './map.service'
import type { MapLayerInfo, PublishResult } from './map.types'

/**
 * 地图模块接口：
 *   GET    /api/v1/map/layers        已发布的栅格图层（从 GIS 的 REST 读取，刷新页面也能恢复）
 *   POST   /api/v1/map/publish       { files } → 发布选中的 .tif/.tiff 文件，返回图层描述
 *   DELETE /api/v1/map/layers/:name 删除一个已发布图层（同时删 GIS 里的存储/Coverage/图层）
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
    const files = (body as { files?: unknown } | null)?.files
    if (!Array.isArray(files)) {
      throw new ApiException(400, 'BAD_REQUEST', '请求体需要 { files: ["<GeoTIFF 绝对路径>", ...] }')
    }
    return this.map.publishFiles(files)
  }

  @Delete('layers/:name')
  @HttpCode(200)
  async deleteLayer(@Param('name') name: string): Promise<{ name: string }> {
    return this.map.deleteLayer(name)
  }
}
