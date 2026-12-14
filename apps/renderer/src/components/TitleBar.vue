<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { OVERALL_LABEL } from '@gis/shared'
import { useServicesStore } from '@/stores/services'
import { useAppStore } from '@/stores/app'
import { useThemeStore } from '@/stores/theme'
import { desktop, desktopAvailable } from '@/api/desktop'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'
import ThemeIcon from '@/styles/icon-svg/ThemeIcon.vue'
import WindowIcon from '@/styles/icon-svg/WindowIcon.vue'
import type { Crumb } from '@/router'

const route = useRoute()
const router = useRouter()
const services = useServicesStore()
const app = useAppStore()
const theme = useThemeStore()

const crumbs = computed<Crumb[]>(() => {
  const list = Array.isArray(route.meta.breadcrumb) ? (route.meta.breadcrumb as Crumb[]) : []
  const backTo = route.meta.backTo
  if (typeof backTo === 'string') {
    const backLabel = route.meta.backLabel
    return [{ label: typeof backLabel === 'string' ? backLabel : '返回', to: backTo }, ...list]
  }
  return list
})

const overall = computed(() => services.overall)
const maximized = computed(() => app.windowState.maximized)
const inService = computed(() => route.path.startsWith('/service'))

const overallTone = computed(() => {
  switch (overall.value) {
    case 'ok':
      return 'success'
    case 'degraded':
      return 'warning'
    case 'down':
      return 'danger'
    case 'starting':
      return 'info'
    default:
      return 'muted'
  }
})

const statusHint = computed(() => {
  if (!desktopAvailable) {
    return '当前不在桌面运行时中：请通过 pnpm dev 启动 Electron 应用，服务管理与窗口控制才可用'
  }
  return `${OVERALL_LABEL[overall.value]} · 打开服务管理`
})

async function toggleMaximize(): Promise<void> {
  const result = await desktop.window.toggleMaximize()
  if (result.data) app.windowState = result.data
}

function openService(): void {
  if (inService.value) return
  void router.push('/service/overview')
}
</script>

<template>
  <header class="titlebar drag-region" @dblclick="toggleMaximize">
    <div class="brand">
      <span class="logo" aria-hidden="true">
        <BrandMark :size="17" />
      </span>
    </div>

    <a-breadcrumb class="crumb no-drag" separator="/">
      <a-breadcrumb-item v-for="(crumb, index) in crumbs" :key="`${crumb.label}-${index}`">
        <a v-if="crumb.to" :href="`#${crumb.to}`">{{ crumb.label }}</a>
        <span v-else>{{ crumb.label }}</span>
      </a-breadcrumb-item>
    </a-breadcrumb>

    <div class="spacer" />

    <div class="tools no-drag">
      <a-tooltip :title="statusHint" placement="bottom">
        <button
          class="status-btn"
          :class="[`tone-${overallTone}`, { active: inService }]"
          type="button"
          @click.stop="openService"
        >
          <span class="dot" />
          <span class="label">{{ OVERALL_LABEL[overall] }}</span>
          <span class="count mono">{{ services.runningCount }}/{{ services.enabled.length }}</span>
        </button>
      </a-tooltip>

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
        <button class="win-btn" type="button" aria-label="最小化" title="最小化" @click.stop="desktop.window.minimize()">
          <WindowIcon name="minimize" />
        </button>
        <button
          class="win-btn"
          type="button"
          :aria-label="maximized ? '还原' : '最大化'"
          :title="maximized ? '还原' : '最大化'"
          @click.stop="toggleMaximize"
        >
          <WindowIcon :name="maximized ? 'restore' : 'maximize'" />
        </button>
        <button class="win-btn close" type="button" aria-label="关闭" title="关闭" @click.stop="desktop.window.close()">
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

.crumb {
  margin-left: var(--space-2);
  line-height: 1;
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

.status-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 11px;
  margin-right: var(--space-2);
  border: 1px solid var(--border-soft);
  border-radius: 999px;
  background: var(--surface-primary);
  color: var(--text-primary);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;

  &:hover {
    border-color: var(--brand-border);
    box-shadow: 0 4px 12px var(--brand-softer);
  }

  &:focus-visible {
    outline: 2px solid var(--brand-primary);
    outline-offset: 1px;
  }

  &.active {
    border-color: var(--brand-border);
    background: var(--brand-soft);
    color: var(--brand-strong);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--status-muted);
  }

  &.tone-success .dot {
    background: var(--status-success);
  }
  &.tone-warning .dot {
    background: var(--status-warning);
  }
  &.tone-danger .dot {
    background: var(--status-danger);
  }
  &.tone-info .dot {
    background: var(--status-info);
  }

  /* 非桌面运行时（overall = unknown）只通过警告色圆点提示，悬停有 tooltip 说明 */
  &.tone-muted .dot {
    background: var(--status-warning);
  }

  .count {
    color: var(--text-muted);
    font-size: 11.5px;
  }

  &.active .count {
    color: var(--brand-strong);
  }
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

  &:hover {
    background: var(--surface-secondary);
    color: var(--text-primary);
  }

  &:focus-visible {
    outline: 2px solid var(--brand-primary);
    outline-offset: -3px;
  }

  &.close:hover {
    background: var(--status-danger);
    color: #fff;
  }
}
</style>
