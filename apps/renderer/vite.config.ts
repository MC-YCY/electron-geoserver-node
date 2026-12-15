import { cpSync, existsSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import Components from 'unplugin-vue-components/vite'
import { AntDesignVueResolver } from 'unplugin-vue-components/resolvers'
import { mars3dPlugin } from 'vite-plugin-mars3d'

const rendererRoot = fileURLToPath(new URL('.', import.meta.url))
const publicDir = fileURLToPath(new URL('./public', import.meta.url))
// Cesium 运行时资源由 mars3d-cesium 包提供（本仓库是 pnpm monorepo，包在仓库根 node_modules）
const cesiumBuild = fileURLToPath(new URL('../../node_modules/mars3d-cesium/Build/Cesium', import.meta.url))

/**
 * vite-plugin-mars3d 自带的静态拷贝按「root 下 node_modules/...」找包，在 monorepo 里找不到，
 * 所以这里按真实路径把 Cesium 资源拷到 public/assets/mars3d-cesium —— dev 直接由 public 托管，
 * build 时 Vite 把 public 原样拷进 dist/assets/mars3d-cesium，正好对上插件注入的 CESIUM_BASE_URL。
 */
function cesiumAssets(): Plugin {
  const copy = (): void => {
    if (!existsSync(cesiumBuild)) {
      console.warn(`[cesium] 未找到 ${cesiumBuild}，跳过静态资源拷贝`)
      return
    }
    const dest = `${publicDir}/assets/mars3d-cesium`
    for (const dir of ['Workers', 'ThirdParty', 'Assets', 'Widgets'] as const) {
      cpSync(`${cesiumBuild}/${dir}`, `${dest}/${dir}`, { recursive: true, force: true })
    }
    cpSync(`${cesiumBuild}/Cesium.js`, `${dest}/Cesium.js`, { force: true })
  }
  return {
    name: 'sabox-cesium-assets',
    buildStart() {
      copy()
    },
    configureServer() {
      copy()
    },
  }
}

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
    cesiumAssets(),
    /**
     * Mars3D 官方 Vite 插件（与 冀北/jibei_shuzishaobing_statistics_ui 同一套接法）：
     * - 往 index.html 注入 `window.CESIUM_BASE_URL` 与 `<script src=".../Cesium.js">`（Cesium 走全局脚本）
     * - 把 `import ... from 'mars3d-cesium'` external 到 `window.Cesium`
     *   （Cesium 必须是全局可变对象：mars3d 启动时要给 Cesium 命名空间挂增强方法，
     *    Rollup 打包出的 ESM 命名空间是冻结的，会报 "Cannot add property _mars3d_include"）
     */
    mars3dPlugin(),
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
    commonjsOptions: {
      // vite-plugin-mars3d 的 config 钩子会重写 include（只保留它读到的值 + mars3d 自身路径），
      // 不显式声明 /node_modules/ 的话，其它 CJS 依赖的默认导出会被解析坏（与参考项目同款写法）
      include: [/node_modules/],
    },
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
