import { Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type {
  CreateProject,
  CreateProjectResult,
  PageQuery,
  Project,
  TowerListQuery,
} from '../../common/contracts'
import { ApiException } from '../../common/core-config'
import { formatLocalDateTime } from '../../common/time'
import type { bizProject, bizProjectTower } from '../../db/schema'
import { ProjectRepository } from './project.repository'
import { parseTowerWorkbook } from './tower-excel'

type ProjectRow = typeof bizProject.$inferSelect
type TowerRow = typeof bizProjectTower.$inferSelect

const STATES = new Set(['default', 'result', 'null', 'failed'])

@Injectable()
export class ProjectService {
  private readonly logger = new Logger(ProjectService.name)

  constructor(private readonly repository: ProjectRepository) {}

  list(query: PageQuery & { keyword?: string }) {
    const { items, total } = this.repository.listProjects({
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
      ...(query.keyword ? { keyword: query.keyword } : {}),
    })
    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      items: items.map((row) => this.toProject(row)),
    }
  }

  detail(id: number): Project {
    const row = this.repository.findById(id)
    if (!row) throw new ApiException(404, 'PROJECT_NOT_FOUND', `工程 ${id} 不存在`)
    return this.toProject(row)
  }

  /**
   * 新建工程（从本机 Excel 导入杆塔）。
   *
   * 桌面端的取舍：Excel 由用户本机选择，core 直接按路径读，不经过 HTTP 上传
   * （避免把几十 MB 的表在进程间搬两遍）；路径由壳校验存在性，这里再兜一次。
   */
  async create(body: CreateProject): Promise<CreateProjectResult> {
    const data = await this.readWorkbook(body.towerFilePath)
    const parsed = await parseTowerWorkbook(data)

    const projectCode = body.projectCode?.trim() || parsed.projectCode || this.generateCode()
    const existing = this.repository.findByCode(projectCode)
    if (existing) {
      throw new ApiException(409, 'PROJECT_CODE_DUPLICATED', `工程编码 ${projectCode} 已存在`)
    }

    const now = formatLocalDateTime()
    const projectName =
      body.projectName?.trim() ||
      parsed.projectCode ||
      basename(body.towerFilePath).replace(/\.[^.]+$/, '')

    const id = this.repository.createProjectWithTowers(
      {
        projectName,
        projectCode,
        towerFilePath: body.towerFilePath,
        towerCount: parsed.rows.length,
        createBy: 'local',
        createTime: now,
        updateBy: 'local',
        updateTime: now,
        remark: body.remark ?? null,
      },
      parsed.rows.map((row) => ({
        projectCode,
        towerName: row.towerName,
        longitude: row.longitude,
        latitude: row.latitude,
        pointType: row.pointType,
        buildType: row.buildType,
        sectionName: row.sectionName,
        prevTower: row.prevTower,
        terrain: row.terrain,
        sensitiveArea: row.sensitiveArea,
        designArea: row.designArea,
        city: row.city,
        district: row.district,
        state: 'default',
        message: '',
        createBy: 'local',
        createTime: now,
      })),
    )

    if (parsed.invalidCoordCount > 0) {
      this.logger.warn(
        `工程 ${id} 有 ${parsed.invalidCoordCount}/${parsed.rows.length} 行经纬度缺失或非法，已入库待现场核对`,
      )
    }

    return {
      project: this.detail(id),
      towerCount: parsed.rows.length,
      invalidCoordCount: parsed.invalidCoordCount,
      headerRow: parsed.headerRow,
    }
  }

  remove(id: number): { deleted: true } {
    if (!this.repository.findById(id)) {
      throw new ApiException(404, 'PROJECT_NOT_FOUND', `工程 ${id} 不存在`)
    }
    this.repository.deleteProjectCascade(id)
    this.logger.log(`工程 ${id} 及其杆塔/分组/结果已删除`)
    return { deleted: true }
  }

  towers(id: number, query: TowerListQuery) {
    this.detail(id) // 工程不存在时抛 404，而不是返回空列表
    const { items, total } = this.repository.listTowers({
      projectId: id,
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
      ...(query.keyword ? { keyword: query.keyword } : {}),
      ...(query.state ? { state: query.state } : {}),
    })
    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      items: items.map((row) => this.toTower(row)),
    }
  }

  private async readWorkbook(path: string): Promise<Buffer> {
    try {
      return await readFile(path)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      throw new ApiException(
        400,
        'EXCEL_UNREADABLE',
        code === 'ENOENT' ? `Excel 文件不存在：${path}` : `Excel 读取失败：${(e as Error).message}`,
      )
    }
  }

  private generateCode(): string {
    return `GC-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`
  }

  private toProject(row: ProjectRow): Project {
    return {
      id: row.id,
      projectName: row.projectName,
      projectCode: row.projectCode,
      towerFilePath: row.towerFilePath ?? '',
      towerCount: row.towerCount ?? 0,
      createBy: row.createBy ?? '',
      createTime: row.createTime ?? null,
      updateTime: row.updateTime ?? null,
      remark: row.remark ?? null,
    }
  }

  private toTower(row: TowerRow) {
    const state = row.state ?? 'default'
    return {
      id: row.id,
      projectId: row.projectId,
      towerName: row.towerName ?? '',
      longitude: row.longitude ?? null,
      latitude: row.latitude ?? null,
      pointType: row.pointType ?? '',
      buildType: row.buildType ?? '',
      sectionName: row.sectionName ?? '',
      prevTower: row.prevTower ?? '',
      terrain: row.terrain ?? '',
      sensitiveArea: row.sensitiveArea ?? '',
      designArea: row.designArea ?? '',
      city: row.city ?? '',
      district: row.district ?? '',
      state: STATES.has(state) ? state : 'default',
      message: row.message ?? '',
    }
  }
}
