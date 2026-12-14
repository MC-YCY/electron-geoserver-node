import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'
import { ensureServerReady } from '@/api/runtime'
import { useRuntimeStore } from '@/stores/runtime'

/**
 * 业务页准入 = 服务端真实可用。
 *
 * 默认对所有路由生效（`meta.requiresServer !== false`），启动页显式豁免。
 * 判定用真实请求（`/api/v1/hello`），因此"端口通了但路由没挂好"也会被挡住。
 *
 * 未就绪时跳到 `/startup` 并带上原目标，启动页在就绪后自动返回 ——
 * 用户不会看到业务页里成片的请求失败。
 */
export function registerGuards(router: Router, pinia: Pinia): void {
  router.beforeEach(async (to) => {
    if (to.meta.requiresServer === false) return true
    if (await ensureServerReady(1500)) return true

    const runtime = useRuntimeStore(pinia)
    void runtime.init()
    return { name: 'startup', query: { to: to.fullPath } }
  })
}
