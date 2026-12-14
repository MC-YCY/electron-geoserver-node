import { spawn } from 'node:child_process'
import * as esbuild from 'esbuild'
import electronPath from 'electron'
import {
  baseOptions,
  mainEntry,
  mainOutfile,
  preloadEntry,
  preloadOutfile,
  root,
} from './esbuild-config.mjs'

/**
 * 仅启动桌面壳（Renderer 需要单独跑 `pnpm dev:renderer`）。
 * 主进程会读取 GIS_RENDERER_URL 指向的开发服务器。
 */
const options = baseOptions(false)

await esbuild.build({ ...options, entryPoints: [mainEntry], outfile: mainOutfile })
await esbuild.build({ ...options, entryPoints: [preloadEntry], outfile: preloadOutfile })

const url = process.env.GIS_RENDERER_URL ?? 'http://localhost:5173/'
const child = spawn(electronPath, ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url, GIS_DESKTOP_DEV: '1' },
})
child.on('exit', (code) => process.exit(code ?? 0))
