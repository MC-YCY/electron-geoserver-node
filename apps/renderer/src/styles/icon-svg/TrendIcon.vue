<script setup lang="ts">
withDefaults(defineProps<{ up: boolean; size?: number }>(), {
  size: 9,
})
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 10 10" aria-hidden="true">
    <path
      :d="up ? 'M5 8V2M2.5 4.5L5 2l2.5 2.5' : 'M5 2v6M2.5 5.5L5 8l2.5-2.5'"
      fill="none"
      stroke="currentColor"
      stroke-width="1.3"
    />
  </svg>
</template>
