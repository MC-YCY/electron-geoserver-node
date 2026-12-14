import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerGuards } from '../guards'

/**
 * 守卫的契约（也就是"业务页准入"的唯一保证）：
 *   服务端业务接口不可用 → 停在 /startup，并记住原目标
 *   可用 → 正常进入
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

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('业务页准入守卫', () => {
  it('服务端不可用 → 跳 /startup 并带上原目标', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('ECONNREFUSED'))))
    const router = makeRouter()
    await router.push('/orders/42')
    expect(router.currentRoute.value.name).toBe('startup')
    expect(router.currentRoute.value.query.to).toBe('/orders/42')
  })

  it('服务端可用 → 正常进入业务页', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))))
    const router = makeRouter()
    await router.push('/')
    expect(router.currentRoute.value.name).toBe('home')
  })

  it('启动页自身不检查（避免死循环）', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('down'))))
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
