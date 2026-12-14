<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import zhCN from 'ant-design-vue/es/locale/zh_CN'
import TitleBar from '@/components/TitleBar.vue'
import CloseConfirm from '@/components/CloseConfirm.vue'
import { buildAntdTheme } from '@/styles/theme'
import { useServicesStore } from '@/stores/services'
import { useAppStore } from '@/stores/app'
import { useThemeStore } from '@/stores/theme'
import { desktopAvailable, desktop } from '@/api/desktop'

const route = useRoute()
const router = useRouter()
const services = useServicesStore()
const app = useAppStore()
const theme = useThemeStore()

const antdTheme = computed(() => buildAntdTheme(theme.isDark))

/** 进入服务管理从右滑入，返回业务程序从左侧滑入 */
const layoutTransition = computed(() =>
  route.path.startsWith('/service') ? 'layout-to-service' : 'layout-to-business'
)

/**
 * 按「程序」而不是按路径分 key：
 * 只有业务 ↔ 服务切换才重建布局，同一程序内部的子页面路由不会重挂侧边栏。
 * 不加 key 时 Transition 会复用上一个布局组件，导致只有面包屑变、内容不换。
 */
const programKey = computed(() => route.path.split('/')[1] || 'business')

let offNavigate: (() => void) | null = null

onMounted(async () => {
  if (!desktopAvailable) return
  services.subscribe()
  await Promise.all([services.fetchAll(), app.init()])
  offNavigate = desktop.app.onNavigate((route) => {
    void router.push(route)
  })
})

onUnmounted(() => {
  services.dispose()
  offNavigate?.()
})
</script>

<template>
  <a-config-provider :theme="antdTheme" :locale="zhCN">
    <div class="app-shell">
      <TitleBar />
      <div class="app-viewport">
        <router-view v-slot="{ Component }">
          <transition :name="layoutTransition" mode="out-in">
            <component :is="Component" :key="programKey" />
          </transition>
        </router-view>
      </div>
      <CloseConfirm />
    </div>
  </a-config-provider>
</template>

<style scoped lang="scss">
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.app-viewport {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>

<style lang="scss">
/* 布局切换：业务程序 ↔ 服务管理，整块工作区滑动淡入淡出（标题栏保持不动） */
.layout-to-service-enter-active,
.layout-to-service-leave-active,
.layout-to-business-enter-active,
.layout-to-business-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
  will-change: opacity, transform;
}

.layout-to-service-enter-from {
  opacity: 0;
  transform: translateX(26px) scale(0.992);
}

.layout-to-service-leave-to {
  opacity: 0;
  transform: translateX(-18px) scale(0.992);
}

.layout-to-business-enter-from {
  opacity: 0;
  transform: translateX(-26px) scale(0.992);
}

.layout-to-business-leave-to {
  opacity: 0;
  transform: translateX(18px) scale(0.992);
}
</style>
