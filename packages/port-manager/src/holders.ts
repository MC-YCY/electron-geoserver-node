import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { PortHolder } from '@gis/shared'

const execFileAsync = promisify(execFile)

const NETSTAT_TIMEOUT = 4000
const TASKLIST_TIMEOUT = 3000

export interface ParsedNetstatRow {
  protocol: string
  localAddress: string
  localPort: number
  remoteAddress: string
  state: string
  pid: number
}

/** 解析 netstat -ano 输出。抽成纯函数以便单测。 */
export function parseNetstat(output: string): ParsedNetstatRow[] {
  const rows: ParsedNetstatRow[] = []
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/\s+/)
    if (parts.length < 4) continue
    const protocol = parts[0].toUpperCase()
    if (protocol !== 'TCP' && protocol !== 'UDP') continue

    const local = parts[1]
    const lastColon = local.lastIndexOf(':')
    if (lastColon <= 0) continue
    const localAddress = local.slice(0, lastColon)
    const localPort = Number.parseInt(local.slice(lastColon + 1), 10)
    if (!Number.isFinite(localPort)) continue

    const isTcp = protocol === 'TCP'
    const state = isTcp ? (parts[3] ?? '') : ''
    const pidRaw = isTcp ? parts[4] : parts[3]
    const pid = Number.parseInt(pidRaw ?? '', 10)
    if (!Number.isFinite(pid)) continue

    rows.push({
      protocol,
      localAddress,
      localPort,
      remoteAddress: isTcp ? (parts[2] ?? '') : '',
      state,
      pid,
    })
  }
  return rows
}

/** 找出监听指定端口的 PID（仅 LISTENING / UDP 绑定） */
export function findListeningPids(rows: ParsedNetstatRow[], port: number): number[] {
  const pids = new Set<number>()
  for (const row of rows) {
    if (row.localPort !== port) continue
    if (row.protocol === 'TCP' && row.state.toUpperCase() !== 'LISTENING') continue
    pids.add(row.pid)
  }
  return [...pids]
}

export function parseTasklistCsv(output: string): { name: string; pid: number } | null {
  const line = output.split(/\r?\n/).find((l) => l.trim().length > 0)
  if (!line) return null
  const cells = line.split('","').map((c) => c.replace(/^"|"$/g, '').trim())
  if (cells.length < 2) return null
  const pid = Number.parseInt(cells[1].replace(/[^\d]/g, ''), 10)
  if (!Number.isFinite(pid)) return null
  return { name: cells[0], pid }
}

async function getProcessName(pid: number): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'tasklist',
      ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
      { timeout: TASKLIST_TIMEOUT, windowsHide: true, shell: false }
    )
    const parsed = parseTasklistCsv(stdout)
    return parsed?.name ?? `PID ${pid}`
  } catch {
    return `PID ${pid}`
  }
}

async function getProcessPath(pid: number): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).Path`],
      { timeout: TASKLIST_TIMEOUT, windowsHide: true, shell: false }
    )
    const value = stdout.trim()
    return value.length > 0 ? value : null
  } catch {
    return null
  }
}

/**
 * 进程名/路径查询缓存。
 * PowerShell 取进程路径单次约 400-900ms，端口页与诊断页会反复查询同一批 PID，
 * 不做缓存会让「刷新」明显卡顿。
 */
interface ProcessInfoCacheEntry {
  name: string
  path: string | null
  at: number
}

const CACHE_TTL_MS = 15_000
const processCache = new Map<number, ProcessInfoCacheEntry>()

async function getProcessInfo(pid: number): Promise<ProcessInfoCacheEntry> {
  const cached = processCache.get(pid)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached

  const [name, path] = await Promise.all([getProcessName(pid), getProcessPath(pid)])
  const entry: ProcessInfoCacheEntry = { name, path, at: Date.now() }
  processCache.set(pid, entry)
  return entry
}

export function clearProcessCache(): void {
  processCache.clear()
}

export interface HolderQueryOptions {
  /** 本应用启动的服务 PID，用于标记 ownedByApp，避免误判为外部进程 */
  ownedPids?: Set<number>
  /** 是否解析可执行文件路径（需要 PowerShell，较慢），默认 true */
  resolvePath?: boolean
}

/** 查询端口占用者。读取失败返回空数组，不抛异常（UI 允许信息不完整）。 */
export async function findPortHolders(
  port: number,
  options: HolderQueryOptions = {}
): Promise<PortHolder[]> {
  let rows: ParsedNetstatRow[] = []
  try {
    const { stdout } = await execFileAsync('netstat', ['-ano'], {
      timeout: NETSTAT_TIMEOUT,
      windowsHide: true,
      shell: false,
      maxBuffer: 8 * 1024 * 1024,
    })
    rows = parseNetstat(stdout)
  } catch {
    return []
  }

  const pids = findListeningPids(rows, port)
  const owned = options.ownedPids ?? new Set<number>()
  const resolvePath = options.resolvePath ?? true

  const holders = await Promise.all(
    pids.map(async (pid) => {
      if (resolvePath) {
        const info = await getProcessInfo(pid)
        return {
          pid,
          processName: info.name,
          executablePath: info.path,
          ownedByApp: owned.has(pid),
        }
      }
      return {
        pid,
        processName: await getProcessName(pid),
        executablePath: null,
        ownedByApp: owned.has(pid),
      }
    })
  )
  return holders
}
