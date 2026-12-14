<script setup lang="ts">
import { useId } from 'vue'

withDefaults(defineProps<{ size?: number; gradient?: boolean }>(), {
  size: 24,
  gradient: false,
})

const gradientId = `brand-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true">
    <defs v-if="gradient">
      <linearGradient :id="gradientId" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="var(--brand-grad-from)" />
        <stop offset="100%" stop-color="var(--brand-grad-to)" />
      </linearGradient>
    </defs>
    <path
      d="M12 2.4c4.2 2.2 7.2 5.6 7.2 10.2 0 4.5-3.2 7.6-7.2 9-4-1.4-7.2-4.5-7.2-9C4.8 8 7.8 4.6 12 2.4Z"
      :fill="gradient ? `url(#${gradientId})` : 'var(--brand-primary)'"
    />
    <path
      d="M12 7.5v9M8.4 11.4 12 15l3.6-3.6"
      fill="none"
      stroke="#fff"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
