<script setup lang="ts">
withDefaults(defineProps<{ name: 'minimize' | 'maximize' | 'restore' | 'close'; size?: number }>(), {
  size: 10,
})
</script>

<template>
  <svg v-if="name === 'minimize'" :width="size" :height="size" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M1 5h8" stroke="currentColor" stroke-width="1.1" />
  </svg>
  <svg v-else-if="name === 'maximize'" :width="size" :height="size" viewBox="0 0 10 10" aria-hidden="true">
    <rect x="1.2" y="1.2" width="7.6" height="7.6" fill="none" stroke="currentColor" stroke-width="1.1" />
  </svg>
  <svg v-else-if="name === 'restore'" :width="size" :height="size" viewBox="0 0 10 10" aria-hidden="true">
    <rect x="1" y="3" width="6" height="6" fill="none" stroke="currentColor" stroke-width="1.1" />
    <path d="M3 3V1h6v6H7" fill="none" stroke="currentColor" stroke-width="1.1" />
  </svg>
  <svg v-else :width="size" :height="size" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.1" />
  </svg>
</template>
