import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/**
 * 业务库 schema（7 张 biz_* 表 + 1 张本地设置表）。
 *
 * 语义完全沿用 `services/java/sql/biz_project.sql`（已随 Java 栈删除，见 git 历史）：
 * - 时间列统一 `yyyy-MM-dd HH:mm:ss` 文本（本地时间），与 `datetime('now','localtime')` 一致
 * - 经纬度/面积/置信度用 `real`
 * - GeoJSON 直接存对象（`text({ mode: 'json' })`）
 *
 * 唯一键是业务语义的一部分，不能省：
 * - `biz_identify_result (task_id, tower_id)` → 识别结果按任务幂等覆盖
 * - `biz_tower_identify_state (tower_id, category)` → 识别状态按「杆塔 × 分析类型」维护
 */

/** 工程 */
export const bizProject = sqliteTable(
  'biz_project',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectName: text('project_name').notNull(),
    /** 优先取 Excel 的「工程code」，缺省由服务端生成 */
    projectCode: text('project_code').notNull(),
    towerFilePath: text('tower_file_path').default(''),
    towerCount: integer('tower_count').default(0),
    createBy: text('create_by').default(''),
    createTime: text('create_time'),
    updateBy: text('update_by').default(''),
    updateTime: text('update_time'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_biz_project_code').on(t.projectCode), index('idx_biz_project_name').on(t.projectName)],
)

/** 工程杆塔明细（Excel 导入） */
export const bizProjectTower = sqliteTable(
  'biz_project_tower',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id').notNull(),
    projectCode: text('project_code').default(''),
    towerName: text('tower_name').default(''),
    longitude: real('longitude'),
    latitude: real('latitude'),
    pointType: text('point_type').default(''),
    buildType: text('build_type').default(''),
    sectionName: text('section_name').default(''),
    prevTower: text('prev_tower').default(''),
    terrain: text('terrain').default(''),
    sensitiveArea: text('sensitive_area').default(''),
    designArea: text('design_area').default(''),
    city: text('city').default(''),
    district: text('district').default(''),
    /** 冗余的当前状态（真正的按类型状态在 biz_tower_identify_state） */
    state: text('state').default('default'),
    message: text('message').default(''),
    createBy: text('create_by').default(''),
    createTime: text('create_time'),
  },
  (t) => [index('idx_biz_tower_project_id').on(t.projectId), index('idx_biz_tower_name').on(t.towerName)],
)

/** 工程分组（= GeoServer workspace 的归属单位） */
export const bizProjectGroup = sqliteTable(
  'biz_project_group',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id').notNull(),
    projectCode: text('project_code').default(''),
    title: text('title').notNull(),
    description: text('description').default(''),
    tifCount: integer('tif_count').default(0),
    /** file：单文件（可调图层顺序）/ folder：文件夹 */
    publishType: text('publish_type').default('file'),
    createBy: text('create_by').default(''),
    createTime: text('create_time'),
    updateBy: text('update_by').default(''),
    updateTime: text('update_time'),
    remark: text('remark'),
  },
  (t) => [index('idx_biz_group_project_id').on(t.projectId)],
)

/** 分组影像（含 GeoServer 发布参数；TIF 只记路径不拷贝） */
export const bizProjectGroupTif = sqliteTable(
  'biz_project_group_tif',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    groupId: integer('group_id').notNull(),
    filePath: text('file_path').notNull(),
    fileName: text('file_name').default(''),
    /** 图层顺序，从 0 开始 */
    sortNum: integer('sort_num').default(0),
    /** 经纬度范围 minX,minY,maxX,maxY（EPSG:4326） */
    bbox: text('bbox').default(''),
    gsWorkspace: text('gs_workspace').default(''),
    gsStore: text('gs_store').default(''),
    gsLayer: text('gs_layer').default(''),
    createBy: text('create_by').default(''),
    createTime: text('create_time'),
  },
  (t) => [index('idx_biz_group_tif_group_id').on(t.groupId)],
)

/** 识别任务（一次「智能初筛」= 一个任务） */
export const bizIdentifyTask = sqliteTable(
  'biz_identify_task',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id').notNull(),
    groupId: integer('group_id'),
    totalCount: integer('total_count').default(0),
    /** 成功 + 无结果 + 失败 */
    doneCount: integer('done_count').default(0),
    resultCount: integer('result_count').default(0),
    /** running / finished / failed */
    status: text('status').default('running'),
    message: text('message').default(''),
    createBy: text('create_by').default(''),
    createTime: text('create_time'),
    updateTime: text('update_time'),
  },
  (t) => [index('idx_biz_identify_task_project').on(t.projectId)],
)

/** 识别结果（面信息存 GeoJSON） */
export const bizIdentifyResult = sqliteTable(
  'biz_identify_result',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    taskId: integer('task_id'),
    projectId: integer('project_id').notNull(),
    groupId: integer('group_id'),
    towerId: integer('tower_id').notNull(),
    towerName: text('tower_name').default(''),
    /** result / null / failed */
    state: text('state').default('null'),
    category: text('category').notNull().default('construction-disturbance'),
    /** model / manual */
    source: text('source').default('model'),
    editable: integer('editable', { mode: 'boolean' }).default(false),
    edited: integer('edited', { mode: 'boolean' }).default(false),
    /** 面积（㎡） */
    area: real('area').default(0),
    confidence: real('confidence').default(0),
    geojson: text('geojson', { mode: 'json' }),
    bbox: text('bbox').default(''),
    spendMs: integer('spend_ms').default(0),
    message: text('message').default(''),
    createTime: text('create_time'),
  },
  (t) => [
    uniqueIndex('uk_biz_identify_result_task_tower').on(t.taskId, t.towerId),
    index('idx_biz_identify_result_tower').on(t.towerId, t.category),
    index('idx_biz_identify_result_project').on(t.projectId, t.groupId, t.category),
  ],
)

/** 杆塔识别状态（按「杆塔 × 分析类型」独立维护） */
export const bizTowerIdentifyState = sqliteTable(
  'biz_tower_identify_state',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id').notNull(),
    groupId: integer('group_id'),
    towerId: integer('tower_id').notNull(),
    category: text('category').notNull().default('construction-disturbance'),
    /** default / result / null / failed */
    state: text('state').default('default'),
    message: text('message').default(''),
    updateTime: text('update_time'),
  },
  (t) => [
    uniqueIndex('uk_tower_state_category').on(t.towerId, t.category),
    index('idx_tower_state_group').on(t.groupId),
    index('idx_tower_state_project').on(t.projectId, t.category),
  ],
)

/** 本地设置（键值；单机单用户，不引入用户表） */
export const appSetting = sqliteTable('app_setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updateTime: text('update_time'),
})

export const schema = {
  bizProject,
  bizProjectTower,
  bizProjectGroup,
  bizProjectGroupTif,
  bizIdentifyTask,
  bizIdentifyResult,
  bizTowerIdentifyState,
  appSetting,
}
