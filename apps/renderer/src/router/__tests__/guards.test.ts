import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerGuards } from '../guards'

/**
 * 守卫的契约（也就是"业务页准入"的唯一保证）：
 *   服务端或 GIS 任一不可用 → 停在 /startup，并记住原目标
 *   两个服务都可用 → 正常进入
 * 用真实路由 + 假 fetch，避免"改了判定逻辑但没人发现"。
 */
const stub = { template: '<div />' }

function makeRouter() {
  const pinia = createPinia()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/startup', name: 'startup', component: stub, meta: { requiresServer: false } },
      { path: '/', name: 'home', component: stub },
      { path: '/orders/:id', name: 'order', component: stub },
    ],
  })
  registerGuards(router, pinia)
  return router
}

/** 按 URL 分流：hello（服务端）与 health（GIS）各自可控 */
function stubFetch(opts: { server: boolean; gis: boolean }): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      const ok = url.includes('/api/v1/hello') ? opts.server : url.includes('/health') ? opts.gis : true
      return ok
        ? Promise.resolve(new Response('{}', { status: 200 }))
        : Promise.reject(new Error('ECONNREFUSED'))
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('业务页准入守卫', () => {
  it('两个服务都不可用 → 跳 /startup 并带上原目标', async () => {
    stubFetch({ server: false, gis: false })
    const router = makeRouter()
    await router.push('/orders/42')
    expect(router.currentRoute.value.name).toBe('startup')
    expect(router.currentRoute.value.query.to).toBe('/orders/42')
  })

  it('服务端可用但 GIS 未就绪 → 仍停在 /startup（不能提前进 business）', async () => {
    stubFetch({ server: true, gis: false })
    const router = makeRouter()
    await router.push('/business/tasks')
    expect(router.currentRoute.value.name).toBe('startup')
    expect(router.currentRoute.value.query.to).toBe('/business/tasks')
  })

  it('GIS 可用但服务端未就绪 → 仍停在 /startup', async () => {
    stubFetch({ server: false, gis: true })
    const router = makeRouter()
    await router.push('/')
    expect(router.currentRoute.value.name).toBe('startup')
  })

  it('服务端与 GIS 都可用 → 正常进入业务页', async () => {
    stubFetch({ server: true, gis: true })
    const router = makeRouter()
    await router.push('/orders/9')
    expect(router.currentRoute.value.name).toBe('order')
  })

  it('启动页自身不检查（避免死循环）', async () => {
    stubFetch({ server: false, gis: false })
    const router = makeRouter()
    await router.push('/startup')
    expect(router.currentRoute.value.name).toBe('startup')
    expect(router.currentRoute.value.query.to).toBeUndefined()
  })

  it('接口返回 5xx 视为未就绪（不是"端口通就行"）', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('boom', { status: 503 }))))
    const router = makeRouter()
    await router.push('/')
    expect(router.currentRoute.value.name).toBe('startup')
  })
})
