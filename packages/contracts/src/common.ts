import { z } from 'zod'

/**
 * 统一错误体：所有非 2xx 响应都是这个形状。
 *
 * 与 RuoYi 的 `{ code, msg, data }` 不同 —— 前端是重写的，直接吃 HTTP 状态码，
 * 不再需要"200 里塞业务错误码"那一层。
 */
export const ApiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  /** 字段级校验错误：`{ 字段名: [原因] }` */
  details: z.record(z.string(), z.array(z.string())).optional(),
})
export type ApiError = z.infer<typeof ApiErrorSchema>

/** 分页查询参数（列表接口共用） */
export const PageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  keyword: z.string().trim().max(100).optional(),
})
export type PageQuery = z.infer<typeof PageQuerySchema>

/** 分页结果包装 */
export function pageResultSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    items: z.array(item),
  })
}

/** 主键 id（路径参数） */
export const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
})

/** 业务状态：识别状态与杆塔状态共用，前端不得自造 */
export const IdentifyStateSchema = z.enum(['default', 'result', 'null', 'failed'])
export type IdentifyState = z.infer<typeof IdentifyStateSchema>
