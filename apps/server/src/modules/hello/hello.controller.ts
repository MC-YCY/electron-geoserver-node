import { Controller, Get } from '@nestjs/common'
import { formatLocalDateTime } from '../../common/time'

/**
 * 模板唯一的接口：证明「进程起得来、端口通、JSON 可用」。
 * 新项目把自己的业务模块并列加在 `modules/` 下即可。
 */
@Controller('hello')
export class HelloController {
  @Get()
  hello(): { message: string; version: string; time: string } {
    return {
      message: 'hello from SA Box core',
      version: process.env.APP_VERSION ?? '0.0.0-dev',
      time: formatLocalDateTime(),
    }
  }
}
