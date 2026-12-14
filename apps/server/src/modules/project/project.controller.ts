import { Controller, Delete, Get, Param, Post, Query, Body } from '@nestjs/common'
import {
  CreateProjectSchema,
  IdParamSchema,
  ProjectListQuerySchema,
  TowerListQuerySchema,
  type CreateProjectResult,
  type PageQuery,
  type Project,
} from '../../common/contracts'
import { parseInput } from '../../common/validate'
import { ProjectService } from './project.service'

@Controller('projects')
export class ProjectController {
  constructor(private readonly service: ProjectService) {}

  /** 工程列表（关键词同时匹配名称与编码） */
  @Get()
  list(@Query() query: unknown): { total: number; page: number; pageSize: number; items: Project[] } {
    return this.service.list(parseInput(ProjectListQuerySchema, query) as PageQuery & { keyword?: string })
  }

  /** 新建工程：按本机 Excel 路径导入杆塔 */
  @Post()
  create(@Body() body: unknown): Promise<CreateProjectResult> {
    return this.service.create(parseInput(CreateProjectSchema, body))
  }

  @Get(':id')
  detail(@Param() params: unknown): Project {
    const { id } = parseInput(IdParamSchema, params)
    return this.service.detail(id)
  }

  /** 删除工程（连带杆塔、分组、影像记录与识别结果） */
  @Delete(':id')
  remove(@Param() params: unknown): { deleted: true } {
    const { id } = parseInput(IdParamSchema, params)
    return this.service.remove(id)
  }

  /** 杆塔列表（分页 + 状态筛选 + 关键词） */
  @Get(':id/towers')
  towers(@Param() params: unknown, @Query() query: unknown) {
    const { id } = parseInput(IdParamSchema, params)
    return this.service.towers(id, parseInput(TowerListQuerySchema, query))
  }
}
