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


</style>
