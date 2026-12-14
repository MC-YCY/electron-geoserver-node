import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { AppInfo, WindowState } from '@gis/shared'
import { desktop } from '@/api/desktop'

export const useAppStore = defineStore('app', () => {
  const info = ref<AppInfo | null>(null)
  const windowState = ref<WindowState>({ maximized: false, focused: true })
  const ready = ref(false)

  async function init(): Promise<void> {
    try {
      const [appInfo, state] = await Promise.all([desktop.app.getInfo(), desktop.window.getState()])
      info.value = appInfo
      windowState.value = state
      desktop.window.onStateChange((next) => {
        windowState.value = next
      })
    } catch {
      // 浏览器预览环境下没有桌面运行时，保持降级展示
    } finally {
      ready.value = true
    }
  }

  return { info, windowState, ready, init }
})
