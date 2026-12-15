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
 * 它会让启动页整块不挂载（只剩标题栏、正文空白）。这里改成给容器交替换动画名，
 * 只重放 CSS 动画、不碰组件挂载，也就不会出现空白。
 */
const program = computed(() => route.path.split('/')[1] || 'business')
const animTick = ref(0)
watch(program, () => {
  animTick.value += 1
})
const animClass = computed(() => `program-in-${animTick.value % 2}`)

/** 业务页停留期间服务端挂了：立即退回启动页，避免下一次点击全是连接失败 */
watch(
  () => runtime.boot?.server,
  (state) => {
    if (state !== 'failed' || route.name === 'startup') return
    void router.replace({ name: 'startup', query: { to: route.fullPath } })
  },
)
</script>

<template>
  <a-config-provider :theme="antdTheme" :locale="zhCN">
    <div class="app-shell">
      <TitleBar />
      <div class="app-viewport" :class="animClass">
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
}

/* 同一组关键帧定义两份：切换 animation-name 才会重放动画（单份同名不会重播） */
.program-in-0 {
  animation: program-in-a 0.18s ease;
}

.program-in-1 {
  animation: program-in-b 0.18s ease;
}

@keyframes program-in-a {
  from {
    opacity: 0;
    transform: translateX(12px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes program-in-b {
  from {
    opacity: 0;
    transform: translateX(12px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/* 减少动效偏好：只保留极短的淡入 */
@media (prefers-reduced-motion: reduce) {
  .program-in-0,
  .program-in-1 {
    animation-duration: 0.08s;
  }
}
</style>
