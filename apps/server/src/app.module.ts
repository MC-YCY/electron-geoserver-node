import { Module, type DynamicModule } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { ApiExceptionFilter, RequestLogInterceptor, type CoreConfig } from './common/core-config'
import { CoreConfigModule } from './common/core-config.module'
import { DatabaseModule } from './db/database.module'
import { ProjectModule } from './modules/project/project.module'
import { SystemModule } from './modules/system/system.module'

/**
 * core 的运行参数由桌面壳以 CLI 参数传入，只能在 `main.ts` 里拿到，
 * 因此根模块用 `forRoot(config)` 动态装配（而不是读全局变量/环境变量）。
 */
@Module({})
export class AppModule {
  static forRoot(config: CoreConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [CoreConfigModule.forRoot(config), DatabaseModule, ProjectModule, SystemModule],
      providers: [
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
        { provide: APP_INTERCEPTOR, useClass: RequestLogInterceptor },
      ],
    }
  }
}
