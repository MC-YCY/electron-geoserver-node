<script setup lang="ts">
import { useRouter } from 'vue-router'
import SideNav from '@/components/SideNav.vue'
import { businessNav } from '@/config/navigation'
import { useServicesStore } from '@/stores/services'

const router = useRouter()
const services = useServicesStore()

function openServiceConsole(): void {
  void router.push('/service/overview')
}
</script>

<template>
  <div class="app-layout">
    <SideNav :groups="businessNav" />
    <main class="app-main">
      <a-alert
        v-if="services.startupBypassed && !services.startupReady"
        class="bypass-alert"
        type="warning"
        show-icon
        message="当前以受限模式运行：部分必需服务未就绪"
      >
        <template #description>
          业务功能可能不可用，请前往服务管理处理。
          <a-button type="link" size="small" @click="openServiceConsole">服务管理</a-button>
        </template>
      </a-alert>

      <div class="layout-content">
        <router-view v-slot="{ Component }">
          <transition name="page-fade" mode="out-in">
            <component :is="Component" />
          </transition>
        </router-view>
      </div>
    </main>
  </div>
</template>

<style scoped lang="scss">
.app-layout {
  display: flex;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.app-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.layout-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.bypass-alert {
  margin: var(--space-4) var(--space-6) 0;
}

.page-fade-enter-active,
.page-fade-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.page-fade-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.page-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
