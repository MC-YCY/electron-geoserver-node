import { Injectable } from '@nestjs/common'
import { and, asc, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm'
import { DatabaseService } from '../../db/database.service'
import {
  bizIdentifyResult,
  bizIdentifyTask,
  bizProject,
  bizProjectGroup,
  bizProjectGroupTif,
  bizProjectTower,
  bizTowerIdentifyState,
} from '../../db/schema'

/**
 * 工程/杆塔的数据访问层。
 *
 * 只做 SQL 与行映射，不含业务判断（编码唯一、Excel 解析、级联顺序都在 service 里）。
 */
@Injectable()
export class ProjectRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db
  }

  /** 列表：一次查出分页行与总数 */
  listProjects(options: { limit: number; offset: number; keyword?: string }) {
    const where = options.keyword
      ? or(
          like(bizProject.projectName, `%${options.keyword}%`),
          like(bizProject.projectCode, `%${options.keyword}%`),
        )
      : undefined

    const items = this.db
      .select()
      .from(bizProject)
      .where(where)
      .orderBy(desc(bizProject.id))
      .limit(options.limit)
      .offset(options.offset)
      .all()

    const total = this.db.select({ value: count() }).from(bizProject).where(where).get()?.value ?? 0
    return { items, total: Number(total) }
  }

  findById(id: number) {
    return this.db.select().from(bizProject).where(eq(bizProject.id, id)).get() ?? null
  }

  findByCode(projectCode: string) {
    return this.db.select().from(bizProject).where(eq(bizProject.projectCode, projectCode)).get() ?? null
  }

  listTowers(options: {
    projectId: number
    limit: number
    offset: number
    keyword?: string
    state?: string
  }) {
    const filters = [eq(bizProjectTower.projectId, options.projectId)]
    if (options.keyword) {
      const kw = `%${options.keyword}%`
      filters.push(or(like(bizProjectTower.towerName, kw), like(bizProjectTower.sectionName, kw))!)
    }
    if (options.state) filters.push(eq(bizProjectTower.state, options.state))
    const where = and(...filters)

    const items = this.db
      .select()
      .from(bizProjectTower)
      .where(where)
      .orderBy(asc(bizProjectTower.id))
      .limit(options.limit)
      .offset(options.offset)
      .all()

    const total = this.db.select({ value: count() }).from(bizProjectTower).where(where).get()?.value ?? 0
    return { items, total: Number(total) }
  }

  /**
   * 建工程 + 批量杆塔（单事务）。
   *
   * 用同步驱动的事务：要么全成功，要么回滚 —— 不会出现「工程建了、杆塔只进了一半」。
   */
  createProjectWithTowers(
    projectValues: typeof bizProject.$inferInsert,
    towers: Omit<typeof bizProjectTower.$inferInsert, 'projectId'>[],
  ): number {
    return this.db.transaction((tx) => {
      const inserted = tx.insert(bizProject).values(projectValues).returning({ id: bizProject.id }).get()
      const projectId = inserted.id
      if (towers.length > 0) {
        tx.insert(bizProjectTower)
          .values(towers.map((t) => ({ ...t, projectId })))
          .run()
      }
      tx.update(bizProject)
        .set({ towerCount: towers.length })
        .where(eq(bizProject.id, projectId))
        .run()
      return projectId
    })
  }

  /** 删除工程并清理其下所有数据（单事务，顺序按外键无关但按语义从子到父） */
  deleteProjectCascade(id: number): boolean {
    return this.db.transaction((tx) => {
      const groupIds = tx
        .select({ id: bizProjectGroup.id })
        .from(bizProjectGroup)
        .where(eq(bizProjectGroup.projectId, id))
        .all()
        .map((r) => r.id)

      if (groupIds.length > 0) {
        tx.delete(bizProjectGroupTif).where(inArray(bizProjectGroupTif.groupId, groupIds)).run()
      }
      tx.delete(bizIdentifyResult).where(eq(bizIdentifyResult.projectId, id)).run()
      tx.delete(bizTowerIdentifyState).where(eq(bizTowerIdentifyState.projectId, id)).run()
      tx.delete(bizIdentifyTask).where(eq(bizIdentifyTask.projectId, id)).run()
      tx.delete(bizProjectGroup).where(eq(bizProjectGroup.projectId, id)).run()
      tx.delete(bizProjectTower).where(eq(bizProjectTower.projectId, id)).run()
      const deleted = tx.delete(bizProject).where(eq(bizProject.id, id)).run()
      return deleted.changes > 0
    })
  }

  /** 健康检查/诊断用：库内若干表的行数 */
  stats(): { projects: number; towers: number } {
    const projects = this.db.select({ value: count() }).from(bizProject).get()?.value ?? 0
    const towers = this.db.select({ value: count() }).from(bizProjectTower).get()?.value ?? 0
    return { projects: Number(projects), towers: Number(towers) }
  }

  /** 保留：给后续「按工程聚合分组数」用，避免调用方自己拼 SQL */
  groupCount(projectId: number): number {
    const row = this.db
      .select({ value: sql<number>`count(*)` })
      .from(bizProjectGroup)
      .where(eq(bizProjectGroup.projectId, projectId))
      .get()
    return Number(row?.value ?? 0)
  }
}
