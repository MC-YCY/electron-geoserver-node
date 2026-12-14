import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { businessRoutes } from './modules/business'
import { serviceRoutes } from './modules/service'

/**
 * 路由骨架（沿用旧分支的「双程序」结构）：
 *   /startup           启动页（唯一豁免服务端就绪检查）
 *   /business/*        业务程序（侧栏 + 内容）
 *   /service/*         服务管理（独立侧栏）
 *
 * 约定：业务路由一律要求服务端就绪（守卫默认开启，见 guards.ts）。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/startup',
    name: 'startup',
    component: () => import('@/views/startup/index.vue'),
    meta: { title: '启动中', requiresServer: false, breadcrumb: [{ label: '启动中' }] },
  },
  businessRoutes,
  serviceRoutes,
  { path: '/', redirect: '/business/tasks' },
  { path: '/:pathMatch(.*)*', redirect: '/business/tasks' },
]

export default createRouter({
  history: createWebHashHistory(),
  routes,
})
