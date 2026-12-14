import { z } from 'zod'

// 校验文案本地化：错误直接可读，前端不必再翻译英文 issue
z.config(z.locales.zhCN())

/**
 * 前后端共享契约（zod schema 为唯一事实来源）。
 *
 * - 后端用它生成 DTO / 校验入参
 * - 渲染层用它校验响应，避免与后端字段漂移
 *
 * 注意：这里只放"传输层契约"，不放数据库行结构（那是 core 内部实现）。
 */
export * from './common'
export * from './project'
export * from './system'
