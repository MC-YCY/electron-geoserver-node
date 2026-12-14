<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { desktopAvailable, getDesktop } from '@/api/desktop'
import type { NavGroup } from '@/config/navigation'

/** 侧边导航：只吃配置，不知道具体业务；两个布局复用同一份实现 */
const props = defineProps<{ groups: NavGroup[] }>()

const route = useRoute()
const openKeys = ref<string[]>(props.groups.map((group) => group.key))
const version = ref('0.1.0')

/** 命中最长的前缀，详情页（/business/tasks/42）仍高亮父模块 */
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

onMounted(async () => {
  if (!desktopAvailable) return
  const info = await getDesktop().app.info()
  version.value = info.version
})
</script>

<template>
  <nav class="sidenav" aria-label="主导航">
    <div class="nav-scroll">
      <a-menu v-model:open-keys="openKeys" mode="inline" :selected-keys="selectedKeys" :inline-indent="14">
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
      <div class="foot-row mono dim">
        <span>v{{ version }}</span>
        <span v-if="!desktopAvailable" class="dev-tag">DEV</span>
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

  &:hover {
    color: inherit;
  }
}

.sidenav-footer {
  padding: 12px 18px 16px;
  border-top: 1px solid var(--border-soft);
  font-size: 11.5px;
}

.foot-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.dev-tag {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--brand-soft);
  color: var(--brand-strong);
  font-size: 10px;
}
</style>
