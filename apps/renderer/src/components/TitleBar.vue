<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useThemeStore } from '@/stores/theme'
import { useRuntimeStore } from '@/stores/runtime'
import { desktopAvailable, getDesktop } from '@/api/desktop'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'
import ThemeIcon from '@/styles/icon-svg/ThemeIcon.vue'
import WindowIcon from '@/styles/icon-svg/WindowIcon.vue'

/**
 * 自绘标题栏：拖动区靠 `.drag-region`，按钮区靠 `.no-drag`。
 * 面包屑来自路由 meta（`breadcrumb` / `backTo`），与旧版一致；
 * 关闭按钮不直接退程序 —— 壳收到后回 `app:close-requested`，由 App 弹确认框。
 */
interface Crumb {
  label: string
  to?: string
}

const route = useRoute()
const router = useRouter()
const theme = useThemeStore()
const maximized = ref(false)
let offState: (() => void) | null = null

const isDesktop = computed(() => desktopAvailable)

const crumbs = computed<Crumb[]>(() => {
  const list = Array.isArray(route.meta.breadcrumb) ? (route.meta.breadcrumb as Crumb[]) : []
  const backTo = route.meta.backTo
  if (typeof backTo === 'string') {
    return [{ label: String(route.meta.backLabel ?? '返回'), to: backTo }, ...list]
  }
  return list
})

/**
 * 总体状态胶囊（旧版样式）：点它进服务管理，服务页里靠面包屑「返回业务程序」回业务。
 * 不做业务/服务切换器 —— 两个程序各自有入口，标题栏只负责"报状态 + 去处理"。
 */
type Tone = 'success' | 'warning' | 'danger' | 'info' | 'muted'

const runtime = useRuntimeStore()
const inService = computed(() => route.path.startsWith('/service'))
const showStatus = computed(() => route.name !== 'startup')

const overall = computed<{ tone: Tone; label: string; hint: string }>(() => {
  const server = runtime.boot?.server
  const gis = runtime.boot?.gis
  if (server === 'failed') {
    return { tone: 'danger', label: '不可用', hint: '服务端未就绪，点击查看详情' }
  }
  if (server === 'ready' && gis === 'ready') {
    return { tone: 'success', label: '全部就绪', hint: '服务端与 GIS 均可用，打开服务管理' }
  }
  if (server === 'ready') {
    return {
      tone: 'warning',
      label: '部分可用',
      hint: gis === 'missing' ? 'GIS 未放置产物，点击查看' : 'GIS 未就绪，点击查看',
    }
  }
  if (runtime.boot) return { tone: 'info', label: '启动中', hint: '正在等待服务端就绪' }
  return { tone: 'muted', label: '未连接', hint: '当前不在桌面运行时中，服务状态不可知' }
})

/** 就绪数量 / 受管数量：与旧版的 `3/4` 同形 */
const readyCount = computed(() => {
  const steps = [runtime.boot?.server, runtime.boot?.gis]
  return steps.filter((step) => step === 'ready').length
})
const totalCount = computed(() => (runtime.boot ? 2 : 0))

function openService(): void {
  if (!inService.value) void router.push('/service/overview')
}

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
    </div>

    <a-breadcrumb class="crumb no-drag" separator="/">
      <a-breadcrumb-item v-for="(item, index) in crumbs" :key="`${item.label}-${index}`">
        <router-link v-if="item.to" :to="item.to">{{ item.label }}</router-link>
        <span v-else>{{ item.label }}</span>
      </a-breadcrumb-item>
    </a-breadcrumb>

    <div class="spacer" />

    <div class="tools no-drag">
      <a-tooltip v-if="showStatus" :title="overall.hint" placement="bottom">
        <button
          class="status-btn"
          :class="[`tone-${overall.tone}`, { active: inService }]"
          type="button"
          @click.stop="openService"
        >
          <span class="dot" />
          <span class="label">{{ overall.label }}</span>
          <span v-if="totalCount > 0" class="count mono">{{ readyCount }}/{{ totalCount }}</span>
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
        <button
          class="win-btn"
          type="button"
          aria-label="最小化"
          title="最小化到任务栏"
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
          title="关闭（可选择收进托盘）"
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

  :deep(a) {
    color: var(--text-secondary);
  }
}

.spacer {
  flex: 1;
  height: 100%;
}

.tools {
  display: flex;
  align-items: center;
  height: 100%;
  gap: var(--space-2);
}

/* 总体状态胶囊（沿用旧版样式：圆点 + 文案 + 就绪计数） */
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
  /* 未连接（非桌面运行时）用警告色圆点，悬停有说明 */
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
