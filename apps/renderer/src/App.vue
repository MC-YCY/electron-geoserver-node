<script setup lang="ts">
import { computed, watch } from 'vue'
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
      <div class="app-viewport">
        <!--
          三个顶层路由（startup / business / service）之间做过渡。
          注意：**不要给 <component> 加 :key** —— 之前加 key 后切程序会出现"只有标题栏、内容不挂载"，
          不同布局本来就是不同组件，Vue 会自然替换，transition 足够。
        -->
        <router-view v-slot="{ Component }">
          <transition name="program" mode="out-in">
            <component :is="Component" />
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
  height: 100vh;
  background: var(--surface-sunken);
}

.app-viewport {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* 程序级过渡：淡入 + 轻微位移，老版本 handoff 的观感（不做大幅滑动，避免闪烁） */
.program-enter-active,
.program-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.program-enter-from {
  opacity: 0;
  transform: translateX(12px);
}

.program-leave-to {
  opacity: 0;
  transform: translateX(-8px);
}

/* 减少动效偏好：只保留极短的淡入淡出 */
@media (prefers-reduced-motion: reduce) {
  .program-enter-active,
  .program-leave-active {
    transition-duration: 0.08s;
  }
}


</style>
