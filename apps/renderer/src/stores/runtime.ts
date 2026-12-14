import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { desktopAvailable, getDesktop } from '@/api/desktop'
import type { BootState } from '@/env'

/**
 * 启动状态（壳推送的快照）。
 *
 * 存在的意义是"给用户看进度"；**放行与否由路由守卫做真实探活决定**，
 * 不单靠这里的 `ready` —— 否则壳与服务端状态不同步时会放进一个还不能用的页面。
 */
export const useRuntimeStore = defineStore('runtime', () => {
  const boot = ref<BootState | null>(null)
  let off: (() => void) | null = null

  const serverReady = computed(() => boot.value?.server === 'ready')
  const message = computed(() => boot.value?.message ?? '正在启动…')
  const elapsed = computed(() => Math.round((boot.value?.elapsedMs ?? 0) / 1000))

  async function init(): Promise<void> {
    // 幂等：main.ts / 守卫 / 启动页都会调，重复订阅会让同一个状态推多次
    if (!desktopAvailable || off) return
    const desktop = getDesktop()
    boot.value = await desktop.boot.getState()
    off = desktop.boot.onStateChange((state) => {
      boot.value = state
    })
  }

  async function retry(): Promise<void> {
    if (!desktopAvailable) return
    boot.value = await getDesktop().boot.retry()
  }

  function dispose(): void {
    off?.()
    off = null
  }

  return { boot, serverReady, message, elapsed, init, retry, dispose }
})
