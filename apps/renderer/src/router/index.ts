import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

/**
 * 模板路由。
 *
 * 约定：**业务路由一律 `meta.requiresServer: true`**（默认值就是 true，
 * 只有启动页显式关闭）。这样新加页面不用记着写守卫，也不会在服务未起时发请求。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/startup',
    name: 'startup',
    component: () => import('@/views/startup/index.vue'),
    meta: { title: '启动中', requiresServer: false },
  },
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/home/index.vue'),
    meta: { title: '工作台' },
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export default createRouter({
  history: createWebHashHistory(),
  routes,
})
