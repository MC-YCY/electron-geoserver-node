#!/usr/bin/env node
/**
 * pnpm gis:sync —— 把 geoserver-node 的最新产物同步进 services/gis。
 *
 * 用法：
 *   pnpm gis:sync                              # 默认浅克隆 gitee 远程最新 master 构建（同伴无需本地克隆 geoserver-node）
 *   pnpm gis:sync --source ../geoserver-node   # 指定本机源码目录（本地开发更快）
 *   pnpm gis:sync --source <git 地址> [--ref <分支|标签>]
 *   pnpm gis:sync --no-verify                  # 跳过冒烟验证
 *
 * 流程：取源（目录 / git 浅克隆到临时目录）→ pnpm install → pnpm bundle + pnpm web:build
 *      → 校验 bundle 内嵌版本 == package.json 的 version（防"陈旧 dist"）
 *      → 覆盖 services/gis/{server.mjs, optional.txt, dist/web} 并写 VERSION
 *      → 缺 sharp 时自动 npm ci --omit=dev → 随机空闲端口冒烟（/health 版本 + /geoserver/web 200）
 *      → 清理临时目录 → 打印 services/gis 的 git diff 供检查提交。
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** 默认来源：geoserver-node 的 gitee 远程（同伴只要跑这条命令，不用先克隆 geoserver-node） */
const DEFAULT_SOURCE = 'https://gitee.com/yin-chunyang/geoserver-node.git'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gisDir = path.join(root, 'services', 'gis')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function printHelp() {
  console.log(`用法：pnpm gis:sync [--source <本地目录|git 地址>] [--ref <分支|标签>] [--no-verify]

  --source <值>   来源，默认 ${DEFAULT_SOURCE}
                  也支持本地目录（如 ../geoserver-node）或其它 git 地址；可用环境变量 GIS_SOURCE 覆盖
  --ref <值>      仅 git 来源：要克隆的分支或标签（默认远程默认分支）
  --no-verify     跳过"起临时实例冒烟"这一步
  -h, --help      显示本说明`)
}

function parseArgs() {
  const options = { source: process.env.GIS_SOURCE || DEFAULT_SOURCE, ref: '', verify: true }
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--') continue // pnpm run xxx -- --flag 时可能带上分隔符
    if (arg === '--source') options.source = args[++i] ?? options.source
    else if (arg.startsWith('--source=')) options.source = arg.slice('--source='.length)
    else if (arg === '--ref') options.ref = args[++i] ?? ''
    else if (arg.startsWith('--ref=')) options.ref = arg.slice('--ref='.length)
    else if (arg === '--no-verify') options.verify = false
    else if (arg === '--help' || arg === '-h') {
      printHelp()
      process.exit(0)
    } else {
      console.error(`未知参数：${arg}（pnpm gis:sync --help 查看用法）`)
      process.exit(2)
    }
  }
  return options
}

/** 同步执行命令；失败即抛错退出 */
function run(cmd, args, cwd, { capture = false, shell = false } = {}) {
  const result = spawnSync(cmd, args, {
    cwd,
    shell,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const detail = capture ? `\n${(result.stderr || result.stdout || '').slice(-600)}` : ''
    throw new Error(`命令失败（退出码 ${result.status}）：${cmd} ${args.join(' ')}${detail}`)
  }
  return result
}

/** 跑 pnpm：优先复用当前 pnpm 的 JS 入口（免 Windows 下 .cmd 的 shell 转义问题） */
function pnpm(args, cwd) {
  const execPath = process.env.npm_execpath
  if (execPath && /\.[cm]?js$/i.test(execPath)) {
    return run(process.execPath, [execPath, ...args], cwd)
  }
  const cmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
  return run(cmd, args, cwd, { shell: process.platform === 'win32' })
}

function git(args, cwd, opts) {
  return run('git', args, cwd, opts)
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

/** 起一个临时实例（随机端口 + 临时 dataDir）验证新产物真的能起来 */
async function smokeVerify(expectedVersion) {
  const port = await freePort()
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'sabox-gis-smoke-'))
  console.log(`[gis:sync] 冒烟验证：临时端口 ${port}，临时数据目录 …`)
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: gisDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      GEOSERVER_TS_DEMO: 'false',
      GEOSERVER_TS_DATA_DIR: dataDir,
      GEOSERVER_TS__HTTP__PORT: String(port),
      GEOSERVER_TS__HTTP__HOST: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr.on('data', (chunk) => {
    logs += String(chunk)
  })
  try {
    const deadline = Date.now() + 40_000
    let health = null
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`GIS 提前退出（code=${child.exitCode}）：\n${logs.slice(-800)}`)
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health`)
        if (response.ok) {
          health = await response.json()
          break
        }
      } catch {
        // 还没监听上，稍后重试
      }
      await sleep(300)
    }
    if (!health) throw new Error(`GIS 40s 内未就绪：\n${logs.slice(-800)}`)
    if (health.version !== expectedVersion) {
      throw new Error(`冒烟失败：/health 版本 ${health.version} ≠ 期望 ${expectedVersion}`)
    }
    const web = await fetch(`http://127.0.0.1:${port}/geoserver/web`)
    if (web.status !== 200) throw new Error(`冒烟失败：/geoserver/web 返回 HTTP ${web.status}`)
    console.log(`[gis:sync] 冒烟通过：/health = ${health.version}，/geoserver/web = 200`)
  } finally {
    child.kill()
    await sleep(300)
    try {
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    } catch {
      // 临时目录清理失败不影响同步结果
    }
  }
}

async function main() {
  const options = parseArgs()
  let sourceDir = ''
  let tempClone = ''

  try {
    // 1) 取源：本地目录直接用；否则（git 地址）浅克隆到临时目录
    const isGitUrl = /^(https?|git|ssh|file):\/\//i.test(options.source) || /^[^\\/]+@[^:]+:/.test(options.source)
    if (!isGitUrl) {
      if (!existsSync(options.source) || !statSync(options.source).isDirectory()) {
        throw new Error(`找不到 geoserver-node 源码目录：${options.source}`)
      }
      sourceDir = path.resolve(options.source)
    } else {
      tempClone = mkdtempSync(path.join(os.tmpdir(), 'sabox-gis-sync-'))
      sourceDir = path.join(tempClone, 'geoserver-node')
      console.log(`[gis:sync] 浅克隆 ${options.source}${options.ref ? `（ref=${options.ref}）` : ''} …`)
      const cloneArgs = ['clone', '--depth', '1', '--single-branch']
      if (options.ref) cloneArgs.push('--branch', options.ref)
      cloneArgs.push(options.source, sourceDir)
      git(cloneArgs, root)
    }

    // 2) 读取版本 + 提交短哈希
    const pkg = JSON.parse(readFileSync(path.join(sourceDir, 'package.json'), 'utf8'))
    const version = String(pkg.version ?? '')
    if (!version) throw new Error('上游 package.json 缺少 version')
    const rev = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: sourceDir, encoding: 'utf8' })
    const hash = rev.status === 0 ? rev.stdout.trim() : 'nogit'
    // 本地源码目录可能带未提交改动：照常构建（方便联调 WIP），但 VERSION 标记 -dirty 并在日志提醒
    const statusRes = spawnSync('git', ['status', '--porcelain'], { cwd: sourceDir, encoding: 'utf8' })
    const dirty = statusRes.status === 0 && statusRes.stdout.trim().length > 0
    const label = `${version}+${hash}${dirty ? '-dirty' : ''}`
    if (dirty) console.warn('[gis:sync] 注意：上游工作区有未提交改动，本次产物包含这些改动（VERSION 标记 -dirty）')
    console.log(`[gis:sync] 来源版本：geoserver-ts ${label}`)

    // 3) 构建：bundle（服务端单文件）+ web:build（管理界面 SPA）
    console.log('[gis:sync] 安装上游依赖（pnpm install --frozen-lockfile）…')
    pnpm(['install', '--frozen-lockfile'], sourceDir)
    console.log('[gis:sync] 打包服务端 bundle …')
    pnpm(['bundle'], sourceDir)
    console.log('[gis:sync] 构建管理界面 …')
    pnpm(['web:build'], sourceDir)

    // 4) 校验：bundle 内嵌版本必须等于 package.json 的 version（防"dist 是旧版本"）
    const bundleFile = path.join(sourceDir, 'dist', 'server.mjs')
    const optionalFile = path.join(sourceDir, 'dist', 'optional.txt')
    const webDir = path.join(sourceDir, 'dist', 'web')
    for (const file of [bundleFile, optionalFile]) {
      if (!existsSync(file)) throw new Error(`上游缺少构建产物：${file}`)
    }
    if (!existsSync(webDir)) throw new Error(`上游缺少管理界面产物：${webDir}（pnpm web:build 未生成？）`)
    const bundleText = readFileSync(bundleFile, 'utf8')
    // 版本号在 bundle 里可能被单/双引号包着（esbuild define 注入 JSON 字符串），按边界匹配防误伤
    const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    if (!new RegExp('(^|[^0-9.])' + escapedVersion + '([^0-9.]|$)').test(bundleText)) {
      throw new Error(`bundle 内嵌版本与 package.json（${version}）不一致——产物可能是旧的，已中止同步`)
    }

    // 5) 覆盖 services/gis
    cpSync(bundleFile, path.join(gisDir, 'server.mjs'), { force: true })
    cpSync(optionalFile, path.join(gisDir, 'optional.txt'), { force: true })
    rmSync(path.join(gisDir, 'dist', 'web'), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    cpSync(webDir, path.join(gisDir, 'dist', 'web'), { recursive: true, force: true })
    writeFileSync(
      path.join(gisDir, 'VERSION'),
      `geoserver-ts ${label}\nsource: ${options.source}\nsynced: ${new Date().toISOString()}\n`,
    )

    // 6) sharp 是 GIS 唯一外置原生依赖：缺了就自动装上（同伴新克隆仓库时省一步）
    const sharpPkg = path.join(gisDir, 'node_modules', 'sharp', 'package.json')
    if (!existsSync(sharpPkg)) {
      console.log('[gis:sync] services/gis 缺少 sharp 依赖，执行 npm ci --omit=dev …')
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
      run(npmCmd, ['ci', '--omit=dev'], gisDir, { shell: process.platform === 'win32' })
    }

    // 7) 冒烟验证（不占用 18082，不打扰正在运行的 pnpm dev）
    if (options.verify) {
      await smokeVerify(version)
    } else {
      console.log('[gis:sync] 已跳过冒烟验证（--no-verify）')
    }

    // 8) 打印变更摘要，交由人工检查后提交
    //    - 必须加 --no-pager：Windows 终端里 git diff/status 输出多时会自动调 less 分页，脚本会卡在 ":" 等按 q
    //    - 变更多时只打计数（管理界面重新构建会让资源哈希整体改名，几十行明细没意义）
    console.log(`[gis:sync] 已同步 geoserver-ts ${label} → services/gis`)
    try {
      const statusRes = spawnSync('git', ['--no-pager', 'status', '--short', '--', 'services/gis'], {
        cwd: root,
        encoding: 'utf8',
      })
      if (statusRes.status === 0) {
        const changed = (statusRes.stdout ?? '')
          .split('\n')
          .map((line) => line.trimEnd())
          .filter(Boolean)
        console.log('[gis:sync] services/gis 当前变更：')
        if (changed.length === 0) {
          console.log('  （无变化）')
        } else if (changed.length <= 8) {
          for (const line of changed) console.log(`  ${line}`)
        } else {
          console.log(`  共 ${changed.length} 项（含管理界面重新构建导致的资源哈希更名），明细用 git status services/gis 查看`)
        }
        const statRes = spawnSync('git', ['--no-pager', 'diff', '--shortstat', '--', 'services/gis'], {
          cwd: root,
          encoding: 'utf8',
        })
        if (statRes.status === 0 && statRes.stdout.trim()) console.log(`  ${statRes.stdout.trim()}`)
      }
    } catch {
      // 不是 git 仓库（或没有 git）时跳过变更展示，不影响同步结果
    }
    console.log('[gis:sync] 下一步：pnpm test && git add services/gis && git commit')
  } finally {
    if (tempClone) {
      try {
        rmSync(tempClone, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
      } catch {
        console.warn(`[gis:sync] 临时克隆目录清理失败，可手动删除：${tempClone}`)
      }
    }
  }
}

main().catch((error) => {
  console.error(`[gis:sync] 失败：${error?.message ?? error}`)
  process.exitCode = 1
})
