import type { RouteRecordRaw } from 'vue-router'

/**
 * 服务管理路由（/service），与业务程序共用同一套布局形态但**独立导航**。
 * 模板阶段只有一个页面（服务概览 = 原来的工作台三卡）；需要日志/端口/诊断时按同样方式加子路由。
 */
export const serviceRoutes: RouteRecordRaw = {
  path: '/service',
  component: () => import('@/layouts/ServiceLayout.vue'),
  redirect: '/service/overview',
  meta: { backTo: '/business/tasks', backLabel: '返回业务程序' },
  children: [
    {
      path: 'overview',
      name: 'service-overview',
      component: () => import('@/views/service/overview/index.vue'),
      meta: {
        title: '服务概览',
        breadcrumb: [{ label: '服务管理', to: '/service/overview' }, { label: '服务概览' }],
      },
    },
  ],
}
