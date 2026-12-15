import type { RouteRecordRaw } from 'vue-router'

/**
 * 业务程序路由（/business）。
 *
 * 父级 `/business` 只负责挂布局；子页面各自带 `breadcrumb`，标题栏据此渲染。
 * 三个页面是**布局示意**：表格 / 指标 / 表单，接真实业务时逐个替换即可。
 */
export const businessRoutes: RouteRecordRaw = {
  path: '/business',
  component: () => import('@/layouts/BusinessLayout.vue'),
  redirect: '/business/tasks',
  children: [
    {
      path: 'tasks',
      name: 'business-tasks',
      component: () => import('@/views/business/tasks/index.vue'),
      meta: {
        title: '任务列表',
        breadcrumb: [{ label: '业务程序', to: '/business/tasks' }, { label: '任务列表' }],
      },
    },
    {
      path: 'map',
      name: 'business-map',
      component: () => import('@/views/business/map/index.vue'),
      meta: {
        title: '地图',
        breadcrumb: [{ label: '业务程序', to: '/business/tasks' }, { label: '地图' }],
      },
    },
    {
      path: 'dashboard',
      name: 'business-dashboard',
      component: () => import('@/views/business/dashboard/index.vue'),
      meta: {
        title: '数据看板',
        breadcrumb: [{ label: '业务程序', to: '/business/tasks' }, { label: '数据看板' }],
      },
    },
    {
      path: 'form',
      name: 'business-form',
      component: () => import('@/views/business/form/index.vue'),
      meta: {
        title: '表单示例',
        breadcrumb: [{ label: '业务程序', to: '/business/tasks' }, { label: '表单示例' }],
      },
    },
  ],
}
