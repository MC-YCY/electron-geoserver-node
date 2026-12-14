<script setup lang="ts">
import { useId } from 'vue'

const gradientId = `layer-preview-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
</script>

<template>
  <svg
    viewBox="0 0 640 320"
    preserveAspectRatio="none"
    style="width: 100%; height: 100%; display: block"
    aria-label="图层预览占位"
  >
    <defs>
      <linearGradient :id="gradientId" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="var(--brand-soft)" />
        <stop offset="100%" stop-color="rgba(190,185,250,0.3)" />
      </linearGradient>
    </defs>
    <rect width="640" height="320" :fill="`url(#${gradientId})`" />
    <path
      d="M0 220 Q160 170 320 210 T640 190"
      fill="none"
      stroke="var(--brand-primary)"
      stroke-width="2"
      opacity="0.5"
    />
    <path
      d="M0 120 Q180 80 340 130 T640 110"
      fill="none"
      stroke="var(--series-4)"
      stroke-width="1.5"
      opacity="0.4"
    />
    <circle cx="200" cy="180" r="5" fill="var(--brand-primary)" />
    <circle cx="410" cy="140" r="4" fill="var(--series-4)" />
    <circle cx="500" cy="220" r="4" fill="var(--series-3)" />
  </svg>
</template>
