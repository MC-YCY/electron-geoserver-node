<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import zhCN from 'ant-design-vue/es/locale/zh_CN'
import TitleBar from '@/components/TitleBar.vue'
import { buildAntdTheme } from '@/styles/theme'
import { useThemeStore } from '@/stores/theme'
import { useRuntimeStore } from '@/stores/runtime'

/** 模板外壳：主题注入 + 标题栏 + 路由出口。新项目在这里加侧边栏/多级布局。 */
const theme = useThemeStore()
const runtime = useRuntimeStore()
const route = useRoute()
const router = useRouter()
const antdTheme = computed(() => buildAntdTheme(theme.isDark))

/**
 * 业务页停留期间服务端挂了（壳会把状态推成 failed）：立即退回启动页。
 * 不处理的话，用户下一次点按钮就是一串 ECONNREFUSED —— 与"进入时"同样要防。
 */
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
        <router-view />
      </div>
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
}
</style>
