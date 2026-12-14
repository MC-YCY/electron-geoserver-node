<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '@/stores/app'
import type { NavGroup } from '@/config/navigation'

const props = defineProps<{
  /** 当前布局所属的导航分组，决定侧栏只显示哪些模块 */
  groups: NavGroup[]
}>()

const route = useRoute()
const app = useAppStore()

const openKeys = ref<string[]>(props.groups.map((group) => group.key))

/** 命中最长的前缀，详情页（/business/projects/P-1024）仍高亮父模块 */
const selectedKeys = computed<string[]>(() => {
  const path = route.path
  let best: string | null = null
  for (const group of props.groups) {
    for (const item of group.items) {
      if (path === item.to || path.startsWith(`${item.to}/`)) {
        if (!best || item.to.length > best.length) best = item.to
      }
    }
  }
  return [best ?? path]
})

function onOpenChange(keys: string[]): void {
  openKeys.value = keys
}

const dataDirLabel = computed(() =>
  app.info?.dataDirMode === 'portable' ? '绿色版 · 数据随程序' : '安装版 · 数据在用户目录'
)
</script>

<template>
  <nav class="sidenav" aria-label="主导航">
    <div class="nav-scroll">
      <a-menu
        mode="inline"
        :selected-keys="selectedKeys"
        :open-keys="openKeys"
        :inline-indent="14"
        @open-change="onOpenChange"
      >
        <a-sub-menu v-for="group in groups" :key="group.key">
          <template #title>
            <span class="sub-title">
              <component :is="group.icon" />
              {{ group.label }}
            </span>
          </template>
          <a-menu-item v-for="item in group.items" :key="item.to">
            <template #icon>
              <component :is="item.icon" />
            </template>
            <router-link :to="item.to" class="menu-link">{{ item.label }}</router-link>
          </a-menu-item>
        </a-sub-menu>
      </a-menu>
    </div>

    <div class="sidenav-footer">
      <div class="foot-row">
        <span class="dim">{{ dataDirLabel }}</span>
      </div>
      <div class="foot-row mono dim">
        <span>v{{ app.info?.appVersion ?? '0.1.0' }}</span>
        <span v-if="app.info?.isDev" class="dev-tag">DEV</span>
      </div>
    </div>
  </nav>
</template>

<style scoped lang="scss">
.sidenav {
  width: var(--sidebar-width);
  flex: 0 0 var(--sidebar-width);
  display: flex;
  flex-direction: column;
  background: var(--surface-glass);
  backdrop-filter: blur(14px);
  border-right: 1px solid var(--border-soft);
}

.nav-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 4px 4px 12px;
}

.sub-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}

.menu-link {
  display: block;
  color: inherit;
  line-height: inherit;
}

.menu-link:hover {
  color: inherit;
}

.sidenav-footer {
  padding: 12px 18px 16px;
  border-top: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
}

.foot-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.dev-tag {
  padding: 0 5px;
  border: 1px solid var(--border-strong);
  border-radius: 3px;
  font-size: 10px;
  color: var(--text-secondary);
}
</style>
