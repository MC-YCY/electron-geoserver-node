import fs from 'node:fs/promises'
import type { LogLevel, LogLine, LogQuery } from '@gis/shared'

const DEFAULT_TAIL_BYTES = 256 * 1024
const DEFAULT_LIMIT = 2000

/** 从一行文本推断级别。优先读 JSON Lines 的 level 字段，其次按关键字。 */
export function detectLevel(line: string): LogLevel {
  const trimmed = line.trimStart()
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { level?: string }
      const level = (parsed.level ?? '').toLowerCase()
      if (level === 'error' || level === 'warn' || level === 'info' || level === 'debug') {
        return level
      }
    } catch {
      // 不是合法 JSON，退化为文本判断
    }
  }
  const upper = line.toUpperCase()
  if (upper.includes('ERROR') || upper.includes('FATAL') || upper.includes('EXCEPTION')) {
    return 'error'
  }
  if (upper.includes('WARN')) return 'warn'
  if (upper.includes('DEBUG') || upper.includes('TRACE')) return 'debug'
  return 'info'
}

/** 大多数服务日志行以时间戳开头，尽量解析出来用于展示 */
export function detectTimestamp(line: string): string | null {
  const iso = line.match(/(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,3})?)/)
  if (iso) {
    const normalized = iso[1].replace(' ', 'T').replace(',', '.')
    const date = new Date(normalized)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  return null
}

export function filterLines(
  rawLines: string[],
  query: Pick<LogQuery, 'level' | 'keyword' | 'limit'>
): { lines: LogLine[]; totalMatched: number } {
  const level = query.level && query.level !== 'all' ? query.level : null
  const keyword = query.keyword?.trim().toLowerCase() ?? ''
  const limit = query.limit && query.limit > 0 ? query.limit : DEFAULT_LIMIT

  const matched: LogLine[] = []
  for (const raw of rawLines) {
    const text = raw.replace(/\r$/, '')
    if (text.trim().length === 0) continue
    if (keyword && !text.toLowerCase().includes(keyword)) continue
    const detected = detectLevel(text)
    if (level && detected !== level) continue
    matched.push({ text, level: detected, at: detectTimestamp(text) })
  }

  // 保留最新 limit 条，符合「看最近异常」的使用场景
  const sliced = matched.length > limit ? matched.slice(matched.length - limit) : matched
  return { lines: sliced, totalMatched: matched.length }
}

export interface ReadLogResult {
  filePath: string
  exists: boolean
  sizeBytes: number
  lines: LogLine[]
  totalMatched: number
  truncated: boolean
}

/**
 * 解码日志字节。
 * Windows 上的 MySQL / GeoServer / Java 默认用系统代码页（简体中文为 GBK）输出，
 * 直接按 UTF-8 读取会把中文写成乱码，因此先严格试 UTF-8，失败再退回 GBK。
 */
export function decodeLogBuffer(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    try {
      return new TextDecoder('gbk').decode(buffer)
    } catch {
      return buffer.toString('utf8')
    }
  }
}

/** 尾读日志文件：只读末尾若干字节，避免大文件整体载入内存（方案 §8.2） */
export async function readLogFile(filePath: string, query: LogQuery): Promise<ReadLogResult> {
  let stats
  try {
    stats = await fs.stat(filePath)
  } catch {
    return {
      filePath,
      exists: false,
      sizeBytes: 0,
      lines: [],
      totalMatched: 0,
      truncated: false,
    }
  }

  if (!stats.isFile()) {
    return { filePath, exists: false, sizeBytes: 0, lines: [], totalMatched: 0, truncated: false }
  }

  const tailBytes = query.tailBytes && query.tailBytes > 0 ? query.tailBytes : DEFAULT_TAIL_BYTES
  const start = Math.max(0, stats.size - tailBytes)
  const length = stats.size - start

  let buffer = Buffer.alloc(length)
  if (length > 0) {
    const handle = await fs.open(filePath, 'r')
    try {
      await handle.read(buffer, 0, length, start)
    } finally {
      await handle.close()
    }
  }

  // 从文件中段开始读时，首行可能是半个字符/半行，按字节丢弃到第一个换行
  const truncated = start > 0
  if (truncated) {
    const firstBreak = buffer.indexOf(0x0a)
    buffer = firstBreak >= 0 ? buffer.subarray(firstBreak + 1) : Buffer.alloc(0)
  }

  const raw = decodeLogBuffer(buffer)
  const rawLines = raw.split(/\r?\n/)
  const { lines, totalMatched } = filterLines(rawLines, query)
  const wasTruncated = truncated || totalMatched > lines.length

  return {
    filePath,
    exists: true,
    sizeBytes: stats.size,
    lines,
    totalMatched,
    truncated: wasTruncated,
  }
}
