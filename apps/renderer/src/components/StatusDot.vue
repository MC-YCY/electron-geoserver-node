<script setup lang="ts">
import { computed } from 'vue'
import { STATUS_LABEL, STATUS_TONE } from '@gis/shared'
import type { ServiceStatus } from '@gis/shared'

const props = withDefaults(
  defineProps<{
    status: ServiceStatus
    /** 是否显示脉冲，用于 启动中/停止中 */
    pulse?: boolean
    size?: 'sm' | 'md'
  }>(),
  { pulse: true, size: 'md' }
)

const tone = computed(() => STATUS_TONE[props.status])
const busy = computed(() => props.status === 'starting' || props.status === 'stopping')
const title = computed(() => STATUS_LABEL[props.status])
</script>

<template>
  <span
    class="status-dot"
    :class="[`tone-${tone}`, `size-${size}`, { pulsing: pulse && busy }]"
    :title="title"
    role="img"
    :aria-label="title"
  />
</template>

<style scoped lang="scss">
.status-dot {
  display: inline-block;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--status-muted);

  &.size-md {
    width: 8px;
    height: 8px;
  }

  &.size-sm {
    width: 6px;
    height: 6px;
  }

  &.tone-success {
    background: var(--status-success);
  }
  &.tone-warning {
    background: var(--status-warning);
  }
  &.tone-danger {
    background: var(--status-danger);
  }
  &.tone-info {
    background: var(--status-info);
  }
  &.tone-muted {
    background: var(--status-muted);
  }

  &.pulsing {
    animation: pulse 1.4s ease-in-out infinite;
  }
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.82);
  }
}
</style>
