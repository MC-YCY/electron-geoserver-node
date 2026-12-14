import { Module } from '@nestjs/common'
import { HelloModule } from './modules/hello/hello.module'

/**
 * 根模块：模板只挂 hello。
 * 新项目在自己的 `modules/<域>` 里建模块，再往 `imports` 里加一行即可。
 */
@Module({ imports: [HelloModule] })
export class AppModule {}
