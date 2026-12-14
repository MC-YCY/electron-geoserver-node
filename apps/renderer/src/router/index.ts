import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

/**
 * 模板只有一个页面。`file://` 加载要求 hash 路由（history 模式打包后会 404）。
 * 新项目在此追加路由即可。
 */
const routes: RouteRecordRaw[] = [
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
