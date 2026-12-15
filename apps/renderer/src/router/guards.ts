import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'
import { waitAllReady } from '@/api/runtime'
import { useRuntimeStore } from '@/stores/runtime'

/**
 * 业务页准入 = **所有服务**真实可用（服务端 + GIS），少一个都不放行。
 *
 * 默认对所有路由生效（`meta.requiresServer !== false`），启动页显式豁免。
 *
 * 判定分两层：
 * 1. **壳的权威状态优先**（Electron）：主进程用真实接口探过 `/api/v1/hello` 与 GIS `/health`，
 *    并监听两个子进程退出（退出会立刻把对应状态回落 `failed`）。两个都 `ready` 就直接放行。
 *    —— 之前每次切路由都在渲染层再探 1.5s：GIS 正忙于 WMS 出图时 `/health` 可能晚一两秒应答，
 *    就会被误判"服务未就绪"踢回启动页，启动页再立刻放行，看起来像"又走了一遍启动流程"。
 * 2. **真实探测兜底**：无壳（浏览器里跑 Vite）或壳还没就绪时，探 `/api/v1/hello` 与 `/health`；
 *    仍未就绪 → `/startup?to=<原目标>`，由启动页继续轮询直到两个服务都可用。
 */
export function registerGuards(router: Router, pinia: Pinia): void {
  router.beforeEach(async (to) => {
    if (to.meta.requiresServer === false) return true

    const runtime = useRuntimeStore(pinia)
    // 等拿一次壳推来的状态（浏览器模式下立即返回）
    await runtime.init()

    // 壳已确认两个服务都就绪：直接放行，不再叠加渲染层短探测
    if (runtime.servicesReady) return true

    // 冷启动 / 浏览器调试：真实接口探测（快速路径）
    if (await waitAllReady({ totalMs: 1500 })) return true

    void runtime.init()
    return { name: 'startup', query: { to: to.fullPath } }
  })
}
