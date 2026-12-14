import type { RouteRecordRaw } from 'vue-router'

/**
 * 业务程序路由（/business）。
 *
 * 父子层级：
 *   /business            → 概览
 *   /business/projects   → 项目管理列表
 *   /business/projects/:id → 项目详情
 *   /business/layers     → 图层资源列表
 *   /business/layers/:id → 图层详情
 *
 * projects / layers 作为「功能父级」只做分组，不渲染组件；
 * 列表与详情都落在 BusinessLayout 的内容出口，URL 仍保持完整的父子路径。
 */
export const businessRoutes: RouteRecordRaw = {
  path: '/business',
  component: () => import('@/layouts/BusinessLayout.vue'),
  children: [
    {
      path: '',
      name: 'business-home',
      component: () => import('@/views/business/home/index.vue'),
      meta: { title: '业务程序', breadcrumb: [{ label: '业务程序' }] },
    },
    {
      path: 'projects',
      children: [
        {
          path: '',
          name: 'projects',
          component: () => import('@/views/business/projects/index.vue'),
          meta: {
            title: '项目管理',
            breadcrumb: [{ label: '业务程序', to: '/business' }, { label: '项目管理' }],
          },
        },
        {
          path: ':id',
          name: 'project-detail',
          component: () => import('@/views/business/projects/detail.vue'),
          meta: {
            title: '项目详情',
            breadcrumb: [
              { label: '业务程序', to: '/business' },
              { label: '项目管理', to: '/business/projects' },
              { label: '详情' },
            ],
          },
        },
      ],
    },
    {
      path: 'layers',
      children: [
        {
          path: '',
          name: 'layers',
          component: () => import('@/views/business/layers/index.vue'),
          meta: {
            title: '图层资源',
            breadcrumb: [{ label: '业务程序', to: '/business' }, { label: '图层资源' }],
          },
        },
        {
          path: ':id',
          name: 'layer-detail',
          component: () => import('@/views/business/layers/detail.vue'),
          meta: {
            title: '图层详情',
            breadcrumb: [
              { label: '业务程序', to: '/business' },
              { label: '图层资源', to: '/business/layers' },
              { label: '详情' },
            ],
          },
        },
      ],
    },
  ],
}
