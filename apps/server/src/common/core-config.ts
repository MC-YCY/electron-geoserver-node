import { Injectable, type ArgumentsHost, type CallHandler, type ExceptionFilter, type NestInterceptor } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { catchError, throwError, type Observable } from 'rxjs'
import type { ApiError } from './contracts'

/** 注入令牌：core 进程的运行参数（由桌面壳以 CLI 参数传入，不读 cwd） */
export const CORE_CONFIG = 'CORE_CONFIG'

export interface CoreConfig {
  host: string
  port: number
  /** 用户数据目录（绝对路径），数据库与日志都落在这里 */
  dataDir: string
  /** 业务库绝对路径（`<dataDir>/data/app.db`） */
  dbPath: string
  /** 迁移 SQL 目录（随包分发，不在用户数据目录内） */
  migrationsDir: string
  version: string
}

/**
 * 全局异常 → `ApiError`。
 *
 * 只暴露可安全外发的 message；未预期异常统一 500 并记原始堆栈到 stdout（由壳收进 core.log）。
 */
@Injectable()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>()
    const status = statusOf(exception)
    const body: ApiError = {
      code: codeOf(exception, status),
      message: messageOf(exception, status),
      // 字段级校验错误必须带给前端，否则只能看到"参数校验失败"这种无信息量的提示
      ...(exception instanceof ApiException && exception.details ? { details: exception.details } : {}),
    }
    if (status >= 500) {
      console.error('[core] 未处理异常', exception)
    }
    void reply.status(status).send(body)
  }
}

/** 校验失败等场景由服务层抛 ApiException；未实现的错误类型一律按 500 处理 */
export class ApiException extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, string[]>,
  ) {
    super(message)
  }
}

function statusOf(e: unknown): number {
  if (e instanceof ApiException) return e.status
  const any = e as { statusCode?: number; status?: number }
  return any?.statusCode ?? any?.status ?? 500
}

function codeOf(e: unknown, status: number): string {
  if (e instanceof ApiException) return e.code
  return status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED'
}

function messageOf(e: unknown, status: number): string {
  if (e instanceof ApiException) return e.message
  const any = e as { message?: string }
  if (status < 500 && any?.message) return any.message
  return '服务内部错误，详见 logs/core.log'
}

/** 统一响应日志：只记方法/路径/状态/耗时，不落业务体（可能含坐标等敏感数据） */
@Injectable()
export class RequestLogInterceptor implements NestInterceptor {
  intercept(context: ArgumentsHost, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<FastifyRequest>()
    const started = Date.now()
    return next.handle().pipe(
      catchError((err) => {
        console.error(`[core] ${req.method} ${req.url} 失败 ${Date.now() - started}ms`, (err as Error)?.message)
        return throwError(() => err)
      }),
    )
  }
}
