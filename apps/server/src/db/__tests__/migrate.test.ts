import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bizIdentifyResult, bizProject, bizTowerIdentifyState, schema } from '../schema'

/**
 * 数据层回归测试：迁移可执行/幂等、唯一键、upsert、JSON 往返。
 *
 * 用真实 SQLite 文件（不用内存库）：WAL 与 `user_version` 语义只在文件库上成立。
 */
const MIGRATIONS = resolve(__dirname, '../../../drizzle')

let dir: string
let sqlite: Database.Database
let db: ReturnType<typeof drizzle<typeof schema>>

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'sa-box-db-'))
  sqlite = new Database(join(dir, 'app.db'))
  sqlite.pragma('journal_mode = WAL')
  db = drizzle({ client: sqlite, schema })
  migrate(db, { migrationsFolder: MIGRATIONS })
})

afterAll(() => {
  sqlite.close()
  rmSync(dir, { recursive: true, force: true })
})

const tables = () =>
  sqlite
    .prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name")
    .all()
    .map((r) => (r as { name: string }).name)

describe('迁移', () => {
  it('建出 8 张业务表 + drizzle 迁移表', () => {
    expect(tables()).toEqual([
      '__drizzle_migrations',
      'app_setting',
      'biz_identify_result',
      'biz_identify_task',
      'biz_project',
      'biz_project_group',
      'biz_project_group_tif',
      'biz_project_tower',
      'biz_tower_identify_state',
    ])
  })

  it('重复执行是幂等的（不会重复建表/报错）', () => {
    expect(() => migrate(db, { migrationsFolder: MIGRATIONS })).not.toThrow()
    expect(tables()).toHaveLength(9)
  })

  it('唯一索引齐全（upsert 依赖它们）', () => {
    const names = sqlite
      .prepare("select name from sqlite_master where type='index' and name not like 'sqlite_%'")
      .all()
      .map((r) => (r as { name: string }).name)
    for (const required of [
      'uk_biz_project_code',
      'uk_biz_identify_result_task_tower',
      'uk_tower_state_category',
    ]) {
      expect(names).toContain(required)
    }
  })
})

describe('语义', () => {
  it('工程编码唯一', () => {
    db.insert(bizProject).values({ projectName: 'A', projectCode: 'GC-1' }).run()
    expect(() => db.insert(bizProject).values({ projectName: 'B', projectCode: 'GC-1' }).run()).toThrow(/UNIQUE/)
  })

  it('杆塔状态按「杆塔 × 类型」upsert 覆盖而不新增行', () => {
    const upsert = (state: string) =>
      db
        .insert(bizTowerIdentifyState)
        .values({ projectId: 1, towerId: 7, category: 'construction-disturbance', state })
        .onConflictDoUpdate({
          target: [bizTowerIdentifyState.towerId, bizTowerIdentifyState.category],
          set: { state },
        })
        .run()
    upsert('default')
    upsert('result')
    const rows = db.select().from(bizTowerIdentifyState).all()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.state).toBe('result')
  })

  it('识别结果按 (task,tower) upsert，面积与 GeoJSON 正确往返', () => {
    const feature = { type: 'Feature', geometry: null, properties: { area: 1 } }
    const upsert = (area: number) =>
      db
        .insert(bizIdentifyResult)
        .values({ taskId: 3, projectId: 1, towerId: 7, area, geojson: [feature], edited: false })
        .onConflictDoUpdate({
          target: [bizIdentifyResult.taskId, bizIdentifyResult.towerId],
          set: { area, edited: true },
        })
        .run()
    upsert(120.5)
    upsert(200.25)

    const rows = db.select().from(bizIdentifyResult).all()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.area).toBeCloseTo(200.25)
    expect(rows[0]?.edited).toBe(true)
    expect(rows[0]?.geojson).toEqual([feature])
  })

  it('清理后查询不受影响（where 条件可用）', () => {
    db.delete(bizProject).where(eq(bizProject.projectCode, 'GC-1')).run()
    expect(db.select().from(bizProject).all()).toHaveLength(0)
  })
})
