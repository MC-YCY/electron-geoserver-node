import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // 与 renderer 的 Vite 别名保持一致，测试才能直接引 `@/…`
    alias: { '@': fileURLToPath(new URL('./apps/renderer/src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['apps/**/*.test.ts'],
    passWithNoTests: true,
  },
})
