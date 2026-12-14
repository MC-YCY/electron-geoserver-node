import type { z } from 'zod'
import { ApiException } from './core-config'

/**
 * 入参校验：把 zod 的错误压成 `details: { 字段: [原因] }`，
 * 前端据此直接标到表单项上，不用解析英文报错串。
 */
export function parseInput<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value)
  if (result.success) return result.data

  const details: Record<string, string[]> = {}
  for (const issue of result.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_'
    ;(details[key] ??= []).push(issue.message)
  }
  throw new ApiException(400, 'VALIDATION_FAILED', '参数校验失败', details)
}
