<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useThemeStore } from '@/stores/theme'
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

const program = computed<'business' | 'service'>(() =>
  route.path.startsWith('/service') ? 'service' : 'business',
)

/** 启动页还没进程序，切换器没有意义（点了也会被守卫挡回来） */
const showProgramSwitch = computed(() => route.name !== 'startup')

const programOptions = [
  { label: '业务', value: 'business' },
  { label: '服务', value: 'service' },
]

function switchProgram(value: string | number): void {
  const target = value === 'service' ? '/service/overview' : '/business/tasks'
  if (route.path !== target) void router.push(target)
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
      <a-segmented
        v-if="showProgramSwitch"
        class="program-switch"
        size="small"
        :value="program"
        :options="programOptions"
        @change="switchProgram"
      />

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

.program-switch {
  margin-right: var(--space-1);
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
