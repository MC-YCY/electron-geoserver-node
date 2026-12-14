import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import Components from 'unplugin-vue-components/vite'
import { AntDesignVueResolver } from 'unplugin-vue-components/resolvers'

const rendererRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  // 通过 --config 指向本文件时，cwd 可能不是 renderer 目录，必须显式指定 root
  root: rendererRoot,
  // file:// 加载必须用相对路径
  base: './',
  plugins: [
    vue(),
    // Ant Design Vue 按需引入（v4 使用 CSS-in-JS，不需要额外样式导入）
    Components({
      dts: false,
      resolvers: [AntDesignVueResolver({ importStyle: false })],
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@gis/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // 端口被占用时自动递增：dev.mjs 会把真实 URL 传给主进程
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome130',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // 拆分第三方依赖：vue / antd / echarts 各自独立，避免主 chunk 过大
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('ant-design-vue') || id.includes('@ant-design')) return 'antd'
          if (id.includes('echarts') || id.includes('zrender')) return 'echarts'
          if (
            id.includes('/vue/') ||
            id.includes('vue-router') ||
            id.includes('pinia') ||
            id.includes('@vue/')
          ) {
            return 'vue'
          }
          return 'vendor'
        },
      },
    },
  },
})
