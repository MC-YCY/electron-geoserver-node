import { Module } from '@nestjs/common'
import { HelloModule } from './modules/hello/hello.module'

/**
 * 根模块：模板只挂 hello。
 *
 * GIS 引擎是**另一个独立服务**（127.0.0.1:18082），由渲染层直连，
 * 不经 core 转发 —— 两个服务各自监听、各自探活，互不代理。
 */
@Module({ imports: [HelloModule] })
export class AppModule {}
