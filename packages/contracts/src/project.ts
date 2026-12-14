import { z } from 'zod'
import { IdentifyStateSchema, PageQuerySchema } from './common'

/** 工程（列表与详情同构；`towerCount` 是冗余统计，写入时维护） */
export const ProjectSchema = z.object({
  id: z.number().int().positive(),
  projectName: z.string(),
  /** 优先取 Excel 的「工程code」，缺省由服务端生成 UUID */
  projectCode: z.string(),
  towerFilePath: z.string(),
  towerCount: z.number().int().nonnegative(),
  createBy: z.string(),
  createTime: z.string().nullable(),
  updateTime: z.string().nullable(),
  remark: z.string().nullable(),
})
export type Project = z.infer<typeof ProjectSchema>

export const ProjectListQuerySchema = PageQuerySchema.extend({
  /** 关键词同时匹配工程名称与工程编码 */
  keyword: z.string().trim().max(100).optional(),
})
export type ProjectListQuery = z.infer<typeof ProjectListQuerySchema>

/**
 * 新建工程。
 *
 * 桌面端的正常路径是「选择本机 Excel」→ 壳把绝对路径交给 core → core 解析入库，
 * 所以 `towerFilePath` 优先；`towerCode`/`towerName` 缺省从 Excel 推导。
 */
export const CreateProjectSchema = z.object({
  towerFilePath: z.string().min(1).max(500),
  projectName: z.string().trim().min(1).max(200).optional(),
  projectCode: z.string().trim().max(64).optional(),
  remark: z.string().max(500).optional(),
})
export type CreateProject = z.infer<typeof CreateProjectSchema>

/** 新建结果：工程本体 + 导入统计（经纬度缺失的行仍入库，但要如实回告） */
export const CreateProjectResultSchema = z.object({
  project: ProjectSchema,
  towerCount: z.number().int().nonnegative(),
  invalidCoordCount: z.number().int().nonnegative(),
  /** 识别到的表头行号，方便现场核对模板 */
  headerRow: z.number().int().positive(),
})
export type CreateProjectResult = z.infer<typeof CreateProjectResultSchema>

/** 杆塔行（Excel 导入结果与列表返回值同构） */
export const TowerSchema = z.object({
  id: z.number().int().positive(),
  projectId: z.number().int().positive(),
  towerName: z.string(),
  longitude: z.number().nullable(),
  latitude: z.number().nullable(),
  pointType: z.string(),
  buildType: z.string(),
  sectionName: z.string(),
  prevTower: z.string(),
  terrain: z.string(),
  sensitiveArea: z.string(),
  designArea: z.string(),
  city: z.string(),
  district: z.string(),
  /** 冗余的当前识别状态；按类型的真实状态在识别状态表 */
  state: IdentifyStateSchema,
  message: z.string(),
})
export type Tower = z.infer<typeof TowerSchema>

export const TowerListQuerySchema = PageQuerySchema.extend({
  state: IdentifyStateSchema.optional(),
  /** 关键词匹配杆塔名称/标段 */
  keyword: z.string().trim().max(100).optional(),
})
export type TowerListQuery = z.infer<typeof TowerListQuerySchema>
