import { Module } from '@nestjs/common'
import { GisModule } from './modules/gis/gis.module'
import { HelloModule } from './modules/hello/hello.module'

/**
 * 根模块：模板挂 hello（自检）与 gis（第三方服务聚合）。
 * 新项目在自己的 `modules/<域>` 里建模块，再往 `imports` 里加一行即可。
 */
@Module({ imports: [HelloModule, GisModule] })
export class AppModule {}
