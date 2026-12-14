<script setup lang="ts">
/** 状态圆点：颜色 + 文案双编码，不只靠颜色区分 */
withDefaults(
  defineProps<{
    tone?: 'success' | 'warning' | 'danger' | 'info' | 'muted'
    label?: string
  }>(),
  { tone: 'muted', label: '' },
)
</script>

<template>
  <span class="status-dot" :class="`tone-${tone}`">
    <span class="dot" aria-hidden="true" />
    <span v-if="label" class="label">{{ label }}</span>
  </span>
</template>

<style scoped lang="scss">
.status-dot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--status-muted);
}

.tone-success .dot {
  background: var(--status-success);
}
.tone-warning .dot {
  background: var(--status-warning);
}
.tone-danger .dot {
  background: var(--status-danger);
}
.tone-info .dot {
  background: var(--status-info);
}
</style>
