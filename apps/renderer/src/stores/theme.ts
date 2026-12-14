import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

export type ThemeMode = 'light' | 'dark'

const STORAGE_KEY = 'gis-desktop:theme'

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
}

function readStoredMode(): ThemeMode | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

/** 把主题写到 <html data-theme>，CSS 变量与 Ant Design 都据此切换 */
export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = mode
}

export const useThemeStore = defineStore('theme', () => {
  const stored = readStoredMode()
  const mode = ref<ThemeMode>(stored ?? (systemPrefersDark() ? 'dark' : 'light'))
  const isDark = computed(() => mode.value === 'dark')

  // 未手动选择前跟随系统；手动切换后固定为用户选择
  let manual = stored !== null

  applyTheme(mode.value)

  const media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null

  media?.addEventListener('change', (event) => {
    if (manual) return
    mode.value = event.matches ? 'dark' : 'light'
    applyTheme(mode.value)
  })

  function persist(next: ThemeMode): void {
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // 忽略存储失败（隐私模式 / 配额不足）
    }
  }

  function toggle(): void {
    manual = true
    mode.value = mode.value === 'dark' ? 'light' : 'dark'
    applyTheme(mode.value)
    persist(mode.value)
  }

  function setMode(next: ThemeMode): void {
    manual = true
    mode.value = next
    applyTheme(next)
    persist(next)
  }

  return { mode, isDark, toggle, setMode }
})
