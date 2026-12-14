import type { RouteRecordRaw } from 'vue-router'

/**
 * 服务管理路由（/service），与业务程序使用完全独立的布局。
 *
 * 父级 /service 通过 meta 下发返回入口，标题栏会把它插入面包屑第一位；
 * 子级页面共享同一个 ServiceLayout，URL 保持 /service/<page> 的层级。
 */
export const serviceRoutes: RouteRecordRaw = {
  path: '/service',
  component: () => import('@/layouts/ServiceLayout.vue'),
  redirect: '/service/overview',
  meta: { backTo: '/business', backLabel: '返回业务程序' },
  children: [
    {
      path: 'overview',
      name: 'service-overview',
      component: () => import('@/views/service/overview/index.vue'),
      meta: {
        title: '服务概览',
        breadcrumb: [{ label: '服务管理' }, { label: '服务概览' }],
      },
    },
    {
      path: 'logs',
      name: 'service-logs',
      component: () => import('@/views/service/logs/index.vue'),
      meta: {
        title: '日志',
        breadcrumb: [{ label: '服务管理', to: '/service/overview' }, { label: '日志' }],
      },
    },
    {
      path: 'ports',
      name: 'service-ports',
      component: () => import('@/views/service/ports/index.vue'),
      meta: {
        title: '端口',
        breadcrumb: [{ label: '服务管理', to: '/service/overview' }, { label: '端口' }],
      },
    },
    {
      path: 'config',
      name: 'service-config',
      component: () => import('@/views/service/config/index.vue'),
      meta: {
        title: '配置',
        breadcrumb: [{ label: '服务管理', to: '/service/overview' }, { label: '配置' }],
      },
    },
    {
      path: 'diagnostics',
      name: 'service-diagnostics',
      component: () => import('@/views/service/diagnostics/index.vue'),
      meta: {
        title: '诊断',
        breadcrumb: [{ label: '服务管理', to: '/service/overview' }, { label: '诊断' }],
      },
    },
  ],
}
