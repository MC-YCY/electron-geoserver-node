import { Global, Module, type DynamicModule } from '@nestjs/common'
import { CORE_CONFIG, type CoreConfig } from './core-config'

/**
 * 运行参数（端口、数据目录、版本）作为全局可注入令牌。
 *
 * 做成 `@Global()` 而不是每个模块各自传递：数据目录几乎每个业务域都要用
 * （数据库路径、上传目录、日志），逐层透传只会制造噪音。
 */
@Global()
@Module({})
export class CoreConfigModule {
  static forRoot(config: CoreConfig): DynamicModule {
    return {
      module: CoreConfigModule,
      global: true,
      providers: [{ provide: CORE_CONFIG, useValue: config }],
      exports: [CORE_CONFIG],
    }
  }
}
