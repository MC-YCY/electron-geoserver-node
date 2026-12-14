import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const alias = {
  '@gis/shared': path.join(root, 'packages/shared/src/index.ts'),
  '@gis/contracts': path.join(root, 'packages/contracts/src/index.ts'),
  '@gis/port-manager': path.join(root, 'packages/port-manager/src/index.ts'),
  '@gis/config-manager': path.join(root, 'packages/config-manager/src/index.ts'),
  '@gis/health-check': path.join(root, 'packages/health-check/src/index.ts'),
  '@gis/log-manager': path.join(root, 'packages/log-manager/src/index.ts'),
  '@gis/service-manager': path.join(root, 'packages/service-manager/src/index.ts'),
}

/**
 * 主进程 / Preload 共用构建参数。
 * 注意：Electron 主进程必须打成 CJS，且 electron 模块保持 external，
 * 否则打包后无法在 app.asar 内解析内置模块。
 */
export function baseOptions(production) {
  return {
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    sourcemap: production ? false : 'inline',
    minify: production,
    external: ['electron'],
    alias,
    nodePaths: [path.join(root, 'node_modules')],
    logLevel: 'info',
    define: {
      'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development'),
    },
    loader: { '.json': 'json' },
  }
}

export const mainEntry = path.join(root, 'apps/desktop/src/main/index.ts')
export const preloadEntry = path.join(root, 'apps/desktop/src/preload/index.ts')
export const mainOutfile = path.join(root, 'apps/desktop/dist/main/index.cjs')
export const preloadOutfile = path.join(root, 'apps/desktop/dist/preload/index.cjs')
