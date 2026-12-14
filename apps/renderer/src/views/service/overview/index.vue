<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { OVERALL_LABEL } from '@gis/shared'
import type { ServiceId } from '@gis/shared'
import { ReloadOutlined, CaretRightOutlined, PoweroffOutlined } from '@ant-design/icons-vue'
import { useServicesStore } from '@/stores/services'
import StatusDot from '@/components/StatusDot.vue'
import StatusTag from '@/components/StatusTag.vue'
import ServiceDetailView from '@/views/service/components/ServiceDetail.vue'
import { MODE_LABEL } from '@/utils/format'

const route = useRoute()
const router = useRouter()
const services = useServicesStore()

const selectedId = ref<ServiceId>('ruoyi')

const overallTone = computed(() => {
  switch (services.overall) {
    case 'ok':
      return 'success'
    case 'degraded':
      return 'warning'
    case 'down':
      return 'danger'
    case 'starting':
      return 'info'
    default:
      return 'muted'
  }
})

const selected = computed(() => services.byId[selectedId.value] ?? services.enabled[0] ?? null)

function applyQuery(): void {
  const { service } = route.query
  if (typeof service === 'string' && services.byId[service]) {
    selectedId.value = service as ServiceId
  }
}

function selectService(id: ServiceId): void {
  selectedId.value = id
  if (route.query.service !== id) {
    void router.replace({ query: { ...route.query, service: id } })
  }
}

/** 详情页里的「查看日志」跳转到日志页并定位服务 */
function openLogs(id: ServiceId): void {
  void router.push({ path: '/service/logs', query: { service: id } })
}

watch(() => route.query, applyQuery, { deep: true })

onMounted(async () => {
  if (services.statuses.length === 0) await services.fetchAll()
  applyQuery()
  if (!route.query.service && selected.value) selectedId.value = selected.value.id
})
</script>

<template>
  <div class="console">
    <header class="console-head">
      <div class="titles">
        <span class="eyebrow">服务管理</span>
        <h1>服务概览</h1>
        <span class="meta">
          <span class="chip" :class="`tone-${overallTone}`">
            <StatusDot
              :status="services.overall === 'ok' ? 'running' : services.overall === 'down' ? 'failed' : 'degraded'"
              size="sm"
            />
            {{ OVERALL_LABEL[services.overall] }}
          </span>
          <span class="mono dim">{{ services.runningCount }} / {{ services.enabled.length }} 运行中</span>
        </span>
      </div>

      <div class="actions">
        <a-button shape="round" :loading="services.loading" @click="services.fetchAll({ refresh: true })">
          <ReloadOutlined />刷新状态
        </a-button>
        <a-button shape="round" @click="services.runAll('start')"><CaretRightOutlined />全部启动</a-button>
        <a-button type="primary" shape="round" @click="services.runAll('stop')"><PoweroffOutlined />全部停止</a-button>
      </div>
    </header>

    <div class="master-detail">
      <aside class="master" aria-label="服务列表">
        <button
          v-for="service in services.enabled"
          :key="service.id"
          type="button"
          class="service-card"
          :class="{ active: service.id === selected?.id }"
          @click="selectService(service.id)"
        >
          <div class="card-top">
            <StatusDot :status="service.status" />
            <span class="name">{{ service.name }}</span>
            <span class="port mono">{{ service.port ?? '—' }}</span>
          </div>
          <div class="card-bottom">
            <StatusTag :status="service.status" />
            <span class="mode">{{ MODE_LABEL[service.mode] ?? service.mode }}</span>
          </div>
        </button>
        <a-empty v-if="services.enabled.length === 0" description="暂无启用的服务" />
      </aside>

      <section class="detail surface">
        <transition name="detail-switch" mode="out-in">
          <ServiceDetailView
            v-if="selected"
            :key="selected.id"
            :service-id="selected.id"
            embedded
            @open-logs="openLogs"
          />
          <div v-else key="empty" class="empty">请选择一个服务。</div>
        </transition>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
.console {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: var(--space-6) var(--space-8) var(--space-6);
  gap: var(--space-4);
}

.console-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  flex: 0 0 auto;
}

.titles {
  min-width: 0;
}

.eyebrow {
  display: block;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.8px;
  color: var(--text-muted);
}

.titles h1 {
  margin: 2px 0 0;
  font-size: 24px;
  font-weight: 650;
  letter-spacing: -0.3px;
}

.meta {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: 6px;
  font-size: 12px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-soft);
  background: var(--surface-secondary);
  font-size: 11.5px;

  &.tone-success {
    border-color: var(--brand-border);
    background: var(--brand-soft);
    color: var(--brand-strong);
  }
  &.tone-warning {
    border-color: rgba(201, 138, 46, 0.28);
    background: rgba(201, 138, 46, 0.1);
    color: var(--status-warning);
  }
  &.tone-danger {
    border-color: rgba(194, 85, 79, 0.28);
    background: rgba(194, 85, 79, 0.1);
    color: var(--status-danger);
  }
  &.tone-info {
    border-color: rgba(95, 155, 132, 0.28);
    background: rgba(95, 155, 132, 0.1);
    color: var(--status-info);
  }
}

.master-detail {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: var(--space-4);
}

.master {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  overflow-y: auto;
  padding-right: 2px;
}

.service-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 11px 13px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-md);
  background: var(--surface-primary);
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;

  &:hover {
    border-color: var(--brand-border);
    transform: translateY(-1px);
  }

  &:focus-visible {
    outline: 2px solid var(--brand-primary);
    outline-offset: 1px;
  }

  &.active {
    border-color: var(--brand-border);
    background: var(--brand-soft);
  }
}

.card-top {
  display: flex;
  align-items: center;
  gap: 7px;

  .name {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .port {
    color: var(--text-secondary);
    font-size: 11.5px;
  }
}

.card-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.mode {
  font-size: 11px;
  color: var(--text-muted);
}

.detail {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  padding: var(--space-5) var(--space-5) var(--space-4);
}

.empty {
  padding: var(--space-6) 0;
  color: var(--text-secondary);
  font-size: 12.5px;
}
</style>

<style lang="scss">
/* 主从切换：作用于 ServiceDetail 子组件根节点，需非 scoped 才能稳定命中 */
.detail-switch-enter-active,
.detail-switch-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}

.detail-switch-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.detail-switch-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
