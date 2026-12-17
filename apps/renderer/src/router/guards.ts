import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'
import { waitAllReady } from '@/api/runtime'
import { useRuntimeStore } from '@/stores/runtime'

/**
 * 业务页准入 = **所有服务**真实可用（服务端 + GIS），少一个都不放行。
 *
 * 默认对所有路由生效（`meta.requiresServer !== false`），启动页显式豁免。
 *
 * 判定分两种运行环境：
 * 1. **Electron（有壳）**：只认壳的权威状态 `runtime.servicesReady`。
 *    主进程用真实接口探过 `/api/v1/hello` 与 GIS `/health`，并监听两个子进程退出；
 *    壳没判定"两个都 ready"就一律去 `/startup`，不再用渲染层探测兜底 ——
 *    否则旧进程还占着端口（接口能通）但新起的 GIS 已经 failed 时，会被"假就绪"放进来，
 *    出现「状态胶囊显示 1/2 却已经进了业务页」的情况。
 * 2. **浏览器调试（无壳）**：没有主进程状态，用 `waitAllReady` 真实探测两个接口兜底。
 */
export function registerGuards(router: Router, pinia: Pinia): void {
  router.beforeEach(async (to) => {
    if (to.meta.requiresServer === false) return true

    const runtime = useRuntimeStore(pinia)
    // 先等拿到壳推来的权威状态（浏览器模式下立即返回，boot 保持 null）
    await runtime.init()

    if (runtime.boot) {
      if (runtime.servicesReady) return true
      return { name: 'startup', query: { to: to.fullPath } }
    }

    // 无壳（浏览器里跑 Vite）：真实接口探测兜底
    if (await waitAllReady({ totalMs: 1500 })) return true
    return { name: 'startup', query: { to: to.fullPath } }
  })
}
