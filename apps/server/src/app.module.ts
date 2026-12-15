import { Module } from '@nestjs/common'
import { HelloModule } from './modules/hello/hello.module'
import { MapModule } from './modules/map/map.module'

/**
 * 根模块：hello（自检）+ map（选本地 TIF 目录 → 调 GIS 的 REST 发布成 WMS 图层）。
 *
 * GIS 引擎是**另一个独立服务**（127.0.0.1:18082）：渲染层直连做探活/取图；
 * 发布这类要读写数据的动作由本服务代为调用 GIS 的 REST（凭据不落到渲染层）。
 */
@Module({ imports: [HelloModule, MapModule] })
export class AppModule {}
