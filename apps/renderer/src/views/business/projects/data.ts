export interface ProjectRow {
  id: string
  name: string
  owner: string
  layers: number
  status: 'active' | 'review' | 'archived'
  updatedAt: string
}

/** 项目管理模块的示例数据：列表页与详情页共用 */
export const PROJECTS: ProjectRow[] = [
  { id: 'P-1024', name: '城市地下管网普查', owner: '张巍', layers: 46, status: 'active', updatedAt: '2026-12-07 09:12' },
  { id: 'P-1018', name: '流域水环境监测', owner: '李颖', layers: 32, status: 'active', updatedAt: '2026-12-06 18:40' },
  { id: 'P-1009', name: '国土空间规划辅助', owner: '王承宇', layers: 58, status: 'review', updatedAt: '2026-12-06 11:05' },
  { id: 'P-0995', name: '市政设施巡检', owner: '陈默', layers: 27, status: 'active', updatedAt: '2026-12-05 16:22' },
  { id: 'P-0971', name: '生态保护红线核查', owner: '赵夕', layers: 19, status: 'archived', updatedAt: '2026-11-29 10:31' },
]
