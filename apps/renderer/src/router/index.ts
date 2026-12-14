import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { businessRoutes } from './modules/business'
import { serviceRoutes } from './modules/service'
import { desktopAvailable } from '@/api/desktop'
import { useServicesStore } from '@/stores/services'

export type { Crumb } from './types'

/**
 * 两个相互独立的一级程序，各自拥有自己的布局、侧栏与路由模块：
 *
 *   1. 业务程序（/business）→ 概览 / 项目管理 / 图层资源
 *   2. 服务管理（/service）→ 服务概览 / 日志 / 端口 / 配置 / 诊断
 *
 * 启动页（/startup）不套任何布局，只在必需服务未就绪时出现。
 */
export const routes: RouteRecordRaw[] = [
  {
    path: '/startup',
    name: 'startup',
    component: () => import('@/views/startup/index.vue'),
    meta: { title: '启动中', breadcrumb: [{ label: '启动中' }] },
  },
  { path: '/', redirect: '/business' },
  businessRoutes,
  serviceRoutes,
  { path: '/:pathMatch(.*)*', redirect: '/business' },
]

const router = createRouter({
  // Electron 以 file:// 加载，必须使用 hash 模式
  history: createWebHashHistory(),
  routes,
})

/**
 * 启动闸门：必需服务未就绪时，业务模块一律引导到 /startup；
 * 服务管理保持可达，便于失败时排查与重试。
 * 浏览器预览没有桌面运行时，直接放行（标题栏会用圆点提示）。
 */
router.beforeEach((to) => {
  if (!desktopAvailable) return true

  const services = useServicesStore()
  const passed = services.startupReady || services.startupBypassed

  if (to.path === '/startup') {
    if (!passed) return true
    const redirect = typeof to.query.redirect === 'string' ? to.query.redirect : '/business'
    return redirect.startsWith('/') ? redirect : '/business'
  }

  if (to.path.startsWith('/business') && !passed) {
    return { path: '/startup', query: { redirect: to.fullPath } }
  }

  return true
})

export default router
