import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { desktopAvailable, getDesktop } from '@/api/desktop'
import type { BootState } from '@/env'

/**
 * 启动状态（壳推送的快照）。
 *
 * 两个用途：
 * 1. 启动页 / 标题栏展示进度；
 * 2. 给路由守卫当「服务是否就绪」的**权威状态** —— 主进程探的是真实接口
 *    （/api/v1/hello、GIS /health），并且监听子进程退出（掉了会立刻回落 failed）。
 *    壳就绪后守卫不再重复做渲染层短探测：GIS 正忙着出图（WMS GetMap）时 /health
 *    可能晚一两秒应答，按旧的 1.5s 探测会把用户误踢回启动页。
 */
export const useRuntimeStore = defineStore('runtime', () => {
  const boot = ref<BootState | null>(null)
  let off: (() => void) | null = null
  let initPromise: Promise<void> | null = null

  const serverReady = computed(() => boot.value?.server === 'ready')
  /** 两个服务都由壳确认就绪（服务端 ready 且 GIS ready） */
  const servicesReady = computed(() => boot.value?.server === 'ready' && boot.value?.gis === 'ready')
  const message = computed(() => boot.value?.message ?? '正在启动…')
  const elapsed = computed(() => Math.round((boot.value?.elapsedMs ?? 0) / 1000))

  async function init(): Promise<void> {
    // 幂等：main.ts / 守卫 / 启动页都会调，只订阅一次；并发调用复用同一个 Promise，
    // 否则守卫 await 到的是"还没拿到 getState"的半成品状态，会误判成未就绪
    if (!desktopAvailable || off) return
    if (initPromise) return initPromise
    initPromise = (async () => {
      try {
        const desktop = getDesktop()
        boot.value = await desktop.boot.getState()
        off = desktop.boot.onStateChange((state) => {
          boot.value = state
        })
      } catch (error) {
        initPromise = null
        throw error
      }
    })()
    return initPromise
  }

  async function retry(): Promise<void> {
    if (!desktopAvailable) return
    boot.value = await getDesktop().boot.retry()
  }

  function dispose(): void {
    off?.()
    off = null
  }

  return { boot, serverReady, servicesReady, message, elapsed, init, retry, dispose }
})
