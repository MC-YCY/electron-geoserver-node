<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import zhCN from 'ant-design-vue/es/locale/zh_CN'
import TitleBar from '@/components/TitleBar.vue'
import CloseConfirm from '@/components/CloseConfirm.vue'
import { buildAntdTheme } from '@/styles/theme'
import { useThemeStore } from '@/stores/theme'
import { useRuntimeStore } from '@/stores/runtime'

/** 外壳：主题注入 + 标题栏 + 路由出口（布局由路由表决定）+ 关闭确认框 */
const theme = useThemeStore()
const runtime = useRuntimeStore()
const route = useRoute()
const router = useRouter()
const antdTheme = computed(() => buildAntdTheme(theme.isDark))

/**
 * 三个顶层程序（startup / business / service）之间的切换动效。
 *
 * 不用 `<transition mode="out-in">`：实测"守卫把我们重定向到 /startup"这条路径上，
 * 它会让启动页整块不挂载（只剩标题栏、正文空白）。
 * 这里用 Web Animations API 对内容容器做"入场"动效：不碰组件挂载（不会空白），可反复重放，
 * 还能按切换方向给不同位移 —— 整体节奏统一为 0.42~0.52s 的缓出曲线，不再是一闪而过。
 */
const program = computed(() => route.path.split('/')[1] || 'business')
const viewportEl = ref<HTMLElement | null>(null)

/** 顶层程序的层级顺序：前进（更大）从右侧进，返回从左侧进；startup 单独处理（像启动幕布） */
const PROGRAM_ORDER: Record<string, number> = { startup: 0, business: 1, service: 2 }
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'

interface Motion {
  keyframes: Keyframe[]
  duration: number
}

/** 进入启动页：轻微放大回正（幕布落下） */
const TO_STARTUP: Motion = {
  keyframes: [
    { opacity: 0, transform: 'scale(1.018)' },
    { opacity: 1, transform: 'scale(1)' },
  ],
  duration: 380,
}

/** 启动页 → 业务/服务：从下方托起 + 淡入（展开） */
const FROM_STARTUP: Motion = {
  keyframes: [
    { opacity: 0, transform: 'translateY(18px) scale(0.992)' },
    { opacity: 1, transform: 'translateY(0) scale(1)' },
  ],
  duration: 520,
}

/** business → service：从右侧推入 */
const FORWARD: Motion = {
  keyframes: [
    { opacity: 0, transform: 'translateX(32px)' },
    { opacity: 1, transform: 'translateX(0)' },
  ],
  duration: 440,
}

/** service → business：从左侧退回 */
const BACK: Motion = {
  keyframes: [
    { opacity: 0, transform: 'translateX(-32px)' },
    { opacity: 1, transform: 'translateX(0)' },
  ],
  duration: 440,
}

const REDUCED_FADE: Motion = {
  keyframes: [{ opacity: 0 }, { opacity: 1 }],
  duration: 180,
}

function pickMotion(from: string, to: string): Motion {
  if (to === 'startup') return TO_STARTUP
  if (from === 'startup') return FROM_STARTUP
  const fromOrder = PROGRAM_ORDER[from] ?? PROGRAM_ORDER.business
  const toOrder = PROGRAM_ORDER[to] ?? PROGRAM_ORDER.business
  return toOrder >= fromOrder ? FORWARD : BACK
}

watch(
  program,
  (next, prev) => {
    if (next === prev) return
    const el = viewportEl.value
    if (!el || typeof el.animate !== 'function') return
    const reduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const motion = reduced ? REDUCED_FADE : pickMotion(prev, next)
    // 可重入：连点切换时取消上一次没播完的动画，避免叠加抖动
    for (const animation of el.getAnimations()) animation.cancel()
    el.animate(motion.keyframes, { duration: motion.duration, easing: EASE_OUT, fill: 'backwards' })
  },
  // DOM 已换成新页面之后再起动画（pre 阶段还是旧内容）
  { flush: 'post' },
)

/**
 * 运行中掉线兜底：壳把任一服务判成未就绪（failed / missing / 回落到 starting）就立刻退回启动页，
 * 避免用户留在业务页点哪都报连接失败。
 * - 冷启动阶段壳还在 starting 时交给路由守卫处理（守卫本来就只认壳的 ready），这里不抢跑；
 * - 进入过"全部就绪"之后再回落（例如 GIS 进程中途退出），不管是什么未就绪状态一律退回。
 */
const everReady = ref(false)

watch(
  () => runtime.boot,
  (boot) => {
    if (!boot) return
    if (runtime.servicesReady) {
      everReady.value = true
      return
    }
    if (route.name === 'startup') return
    const broken =
      boot.server === 'failed' || boot.server === 'missing' || boot.gis === 'failed' || boot.gis === 'missing'
    if (!broken && !everReady.value) return
    void router.replace({ name: 'startup', query: { to: route.fullPath } })
  },
  { immediate: true },
)
</script>

<template>
  <a-config-provider :theme="antdTheme" :locale="zhCN">
    <div class="app-shell">
      <TitleBar />
      <div ref="viewportEl" class="app-viewport">
        <!-- 布局由路由表切换，不做额外 key 包装 -->
        <router-view />
      </div>
      <CloseConfirm />
    </div>
  </a-config-provider>
</template>

<style scoped lang="scss">
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--surface-sunken);
}

.app-viewport {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  /* 切换动画由 JS（Web Animations API）驱动，见上方注释；CSS 只兜底不干扰布局 */
  transform-origin: 50% 42%;
}
</style>
