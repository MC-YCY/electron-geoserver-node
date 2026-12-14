import * as esbuild from 'esbuild'
import {
  baseOptions,
  mainEntry,
  mainOutfile,
  preloadEntry,
  preloadOutfile,
} from './esbuild-config.mjs'

const production = process.argv.includes('--production')
const options = baseOptions(production)

await Promise.all([
  esbuild.build({ ...options, entryPoints: [mainEntry], outfile: mainOutfile }),
  esbuild.build({
    ...options,
    entryPoints: [preloadEntry],
    outfile: preloadOutfile,
    // Preload 运行在隔离上下文，不允许多余的 Node 能力暴露面
    external: ['electron'],
  }),
])

console.log(`[build:main] done (${production ? 'production' : 'development'})`)
