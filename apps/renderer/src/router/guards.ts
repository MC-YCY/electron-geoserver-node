import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'
import { waitAllReady } from '@/api/runtime'
import { useRuntimeStore } from '@/stores/runtime'

/**
 * 业务页准入 = **所有服务**真实可用（服务端 + GIS），少一个都不放行。
 *
 * 默认对所有路由生效（`meta.requiresServer !== false`），启动页显式豁免。
 * 判定用真实请求（服务端 `/api/v1/hello`、GIS `/health`），因此"端口通了但路由没挂好"也会被挡住。
 *
 * 未全部就绪时跳到 `/startup` 并带上原目标，启动页继续轮询、两个服务都就绪后自动返回 ——
 * 用户不会看到业务页里成片的请求失败，也不会在 GIS 还在启动时提前进入 business。
 */
export function registerGuards(router: Router, pinia: Pinia): void {
  router.beforeEach(async (to) => {
    if (to.meta.requiresServer === false) return true

    // 快速路径：热启动时两个服务都能应答就直接放行；
    // 任一未就绪就交给启动页展示进度（那里会一直等到全部就绪）
    if (await waitAllReady({ totalMs: 1500 })) return true

    const runtime = useRuntimeStore(pinia)
    void runtime.init()
    return { name: 'startup', query: { to: to.fullPath } }
  })
}
