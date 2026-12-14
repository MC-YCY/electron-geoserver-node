<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useThemeStore } from '@/stores/theme'
import { desktopAvailable, getDesktop } from '@/api/desktop'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'
import ThemeIcon from '@/styles/icon-svg/ThemeIcon.vue'
import WindowIcon from '@/styles/icon-svg/WindowIcon.vue'

/**
 * 无边框窗口的自绘标题栏：拖动区靠 `.drag-region`，按钮区靠 `.no-drag`。
 * 保留原有视觉（品牌块 + 窗口控制 + 主题切换），去掉面包屑与服务状态（模板不需要）。
 */
const theme = useThemeStore()
const maximized = ref(false)
let offState: (() => void) | null = null

const isDesktop = computed(() => desktopAvailable)

onMounted(async () => {
  if (!desktopAvailable) return
  const desktop = getDesktop()
  maximized.value = (await desktop.window.getState()).maximized
  offState = desktop.window.onStateChange((state) => {
    maximized.value = state.maximized
  })
})

onUnmounted(() => offState?.())

async function toggleMaximize(): Promise<void> {
  if (!desktopAvailable) return
  maximized.value = await getDesktop().window.toggleMaximize()
}

function minimize(): void {
  if (desktopAvailable) void getDesktop().window.minimize()
}

function close(): void {
  if (desktopAvailable) void getDesktop().window.close()
}
</script>

<template>
  <header class="titlebar drag-region" @dblclick="toggleMaximize">
    <div class="brand">
      <span class="logo" aria-hidden="true">
        <BrandMark :size="17" />
      </span>
      <span class="name">SA Box</span>
    </div>

    <div class="spacer" />

    <div class="tools no-drag">
      <div class="win-controls">
        <button
          class="win-btn theme-toggle"
          type="button"
          :aria-label="theme.isDark ? '切换到亮色主题' : '切换到暗色主题'"
          :title="theme.isDark ? '切换到亮色主题' : '切换到暗色主题'"
          @click.stop="theme.toggle()"
        >
          <ThemeIcon :dark="theme.isDark" />
        </button>
        <button
          class="win-btn"
          type="button"
          aria-label="最小化"
          title="最小化"
          :disabled="!isDesktop"
          @click.stop="minimize"
        >
          <WindowIcon name="minimize" />
        </button>
        <button
          class="win-btn"
          type="button"
          :aria-label="maximized ? '还原' : '最大化'"
          :title="maximized ? '还原' : '最大化'"
          :disabled="!isDesktop"
          @click.stop="toggleMaximize"
        >
          <WindowIcon :name="maximized ? 'restore' : 'maximize'" />
        </button>
        <button
          class="win-btn close"
          type="button"
          aria-label="关闭"
          title="关闭"
          :disabled="!isDesktop"
          @click.stop="close"
        >
          <WindowIcon name="close" />
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped lang="scss">
.titlebar {
  height: var(--titlebar-height);
  flex: 0 0 var(--titlebar-height);
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding-left: var(--space-4);
  background: var(--surface-glass);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--border-soft);
  user-select: none;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}

.logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 9px;
  background: var(--brand-soft);
}

.name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  letter-spacing: 0.2px;
}

.spacer {
  flex: 1;
  height: 100%;
}

.tools {
  display: flex;
  align-items: center;
  height: 100%;
}

.win-controls {
  display: flex;
  height: 100%;
}

.win-btn {
  width: 44px;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;

  &:hover:not(:disabled) {
    background: var(--surface-secondary);
    color: var(--text-primary);
  }

  &:focus-visible {
    outline: 2px solid var(--brand-primary);
    outline-offset: -3px;
  }

  &:disabled {
    cursor: default;
    opacity: 0.45;
  }

  &.close:hover:not(:disabled) {
    background: var(--status-danger);
    color: #fff;
  }
}
</style>
