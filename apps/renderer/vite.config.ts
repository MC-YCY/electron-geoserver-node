import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import Components from 'unplugin-vue-components/vite'
import { AntDesignVueResolver } from 'unplugin-vue-components/resolvers'

const rendererRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  // 通过 --config 指向本文件时 cwd 可能不是 renderer 目录，必须显式指定 root
  root: rendererRoot,
  // 打包后由 Electron 以 file:// 加载，必须用相对路径
  base: './',
  plugins: [
    vue(),
    // Ant Design Vue 按需引入（v4 走 CSS-in-JS，不需要额外样式导入）
    Components({
      dts: false,
      resolvers: [AntDesignVueResolver({ importStyle: false })],
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // 必须显式绑定 IPv4：默认会监听 [::1]，而 Electron 与 wait-on 都按 127.0.0.1 访问
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome130',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // 第三方拆包，避免主 chunk 过大
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('ant-design-vue') || id.includes('@ant-design')) return 'antd'
          if (id.includes('/vue/') || id.includes('vue-router') || id.includes('pinia') || id.includes('@vue/')) {
            return 'vue'
          }
          return 'vendor'
        },
      },
    },
  },
})
