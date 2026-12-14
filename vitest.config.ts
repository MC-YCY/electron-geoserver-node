import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@gis/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
      '@gis/port-manager': fileURLToPath(
        new URL('./packages/port-manager/src/index.ts', import.meta.url)
      ),
      '@gis/config-manager': fileURLToPath(
        new URL('./packages/config-manager/src/index.ts', import.meta.url)
      ),
      '@gis/health-check': fileURLToPath(
        new URL('./packages/health-check/src/index.ts', import.meta.url)
      ),
      '@gis/log-manager': fileURLToPath(
        new URL('./packages/log-manager/src/index.ts', import.meta.url)
      ),
      '@gis/service-manager': fileURLToPath(
        new URL('./packages/service-manager/src/index.ts', import.meta.url)
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts'],
  },
})
