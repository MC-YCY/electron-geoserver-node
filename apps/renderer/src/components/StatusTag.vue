<script setup lang="ts">
import { computed } from 'vue'
import { STATUS_LABEL, STATUS_TONE } from '@gis/shared'
import type { ServiceStatus } from '@gis/shared'
import StatusDot from './StatusDot.vue'

const props = defineProps<{ status: ServiceStatus }>()

const tone = computed(() => STATUS_TONE[props.status])
const label = computed(() => STATUS_LABEL[props.status])
</script>

<template>
  <span class="status-tag" :class="`tone-${tone}`">
    <StatusDot :status="status" size="sm" />
    <span>{{ label }}</span>
  </span>
</template>

<style scoped lang="scss">
.status-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 1px 9px 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-soft);
  background: var(--surface-secondary);
  font-size: 12px;
  line-height: 19px;
  white-space: nowrap;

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
  &.tone-muted {
    color: var(--text-secondary);
  }
}
</style>
