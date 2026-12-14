import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common'
import type { FastifyReply } from 'fastify'

/** 统一错误体：模板里所有非 2xx 响应都长这样，前端只需认一种形状 */
export interface ApiError {
  code: string
  message: string
  /** 字段级校验错误：`{ 字段名: [原因] }` */
  details?: Record<string, string[]>
}

/** 业务层抛这个；未预期异常一律按 500 处理 */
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

export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>()
    const status = exception instanceof ApiException ? exception.status : statusOf(exception)
    const body: ApiError = {
      code: exception instanceof ApiException ? exception.code : status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED',
      message: exception instanceof ApiException ? exception.message : messageOf(exception, status),
      ...(exception instanceof ApiException && exception.details ? { details: exception.details } : {}),
    }
    if (status >= 500) console.error('[server] 未处理异常', exception)
    void reply.status(status).send(body)
  }
}

function statusOf(exception: unknown): number {
  const any = exception as { statusCode?: number; status?: number }
  return any?.statusCode ?? any?.status ?? 500
}

function messageOf(exception: unknown, status: number): string {
  if (status >= 500) return '服务内部错误，详见控制台日志'
  const any = exception as { message?: string }
  return any?.message ?? '请求失败'
}
