import { Global, Module } from '@nestjs/common'
import { DatabaseService } from './database.service'

/**
 * 数据库模块做成全局的：分组/工程/识别几乎每个业务域都要落库，
 * 逐个 `imports: [DatabaseModule]` 只会让模块图变噪。
 */
@Global()
@Module({ providers: [DatabaseService], exports: [DatabaseService] })
export class DatabaseModule {}
