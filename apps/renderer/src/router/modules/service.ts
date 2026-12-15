import type { RouteRecordRaw } from 'vue-router'

/**
 * 服务管理路由（/service）：只有服务概览一个页面，所以**不设左侧菜单**（内容占满宽度）。
 * 以后需要日志/端口/诊断等多个页面时，再在 ServiceLayout 里把 SideNav 加回来。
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
