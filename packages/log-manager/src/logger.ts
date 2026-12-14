import fs from 'node:fs'
import path from 'node:path'
import type { AppLogEvent, LogLevel } from '@gis/shared'

export interface AppLoggerOptions {
  dir: string
  fileName?: string
  maxFileBytes?: number
  maxFiles?: number
  /** 同时输出到 stdout，便于开发期在终端观察 */
  mirrorToConsole?: boolean
}

/**
 * 桌面主进程结构化日志（方案 §8.2）。
 * 使用 JSON Lines，便于检索与诊断包收集；不记录密码、令牌等敏感信息。
 */
export class AppLogger {
  private readonly dir: string
  private readonly filePath: string
  private readonly maxFileBytes: number
  private readonly maxFiles: number
  private readonly mirrorToConsole: boolean
  private size = 0

  constructor(options: AppLoggerOptions) {
    this.dir = options.dir
    this.filePath = path.join(options.dir, options.fileName ?? 'desktop.log')
    this.maxFileBytes = options.maxFileBytes ?? 5 * 1024 * 1024
    this.maxFiles = options.maxFiles ?? 5
    this.mirrorToConsole = options.mirrorToConsole ?? false
    fs.mkdirSync(this.dir, { recursive: true })
    try {
      this.size = fs.statSync(this.filePath).size
    } catch {
      this.size = 0
    }
  }

  get path(): string {
    return this.filePath
  }

  private rotateIfNeeded(incomingBytes: number): void {
    if (this.size + incomingBytes <= this.maxFileBytes) return
    for (let index = this.maxFiles - 1; index >= 1; index -= 1) {
      const from = `${this.filePath}.${index}`
      const to = `${this.filePath}.${index + 1}`
      try {
        fs.renameSync(from, to)
      } catch {
        // 不存在则忽略
      }
    }
    try {
      fs.renameSync(this.filePath, `${this.filePath}.1`)
    } catch {
      // 忽略
    }
    this.size = 0
  }

  log(event: Omit<AppLogEvent, 'timestamp'> & { level: LogLevel }): void {
    const record: AppLogEvent = { timestamp: new Date().toISOString(), ...event }
    const line = `${JSON.stringify(record)}\n`
    const bytes = Buffer.byteLength(line, 'utf8')
    try {
      this.rotateIfNeeded(bytes)
      fs.appendFileSync(this.filePath, line, 'utf8')
      this.size += bytes
    } catch {
      // 日志写入失败不能影响主流程
    }
    if (this.mirrorToConsole) {
      const head = `[${record.level.toUpperCase()}] ${record.source}/${record.event}`
      console.log(`${head} ${record.message}`)
    }
  }

  debug(source: AppLogEvent['source'], event: string, message: string, details?: Record<string, unknown>): void {
    this.log({ level: 'debug', source, event, message, details })
  }

  info(source: AppLogEvent['source'], event: string, message: string, details?: Record<string, unknown>): void {
    this.log({ level: 'info', source, event, message, details })
  }

  warn(source: AppLogEvent['source'], event: string, message: string, details?: Record<string, unknown>): void {
    this.log({ level: 'warn', source, event, message, details })
  }

  error(source: AppLogEvent['source'], event: string, message: string, details?: Record<string, unknown>): void {
    this.log({ level: 'error', source, event, message, details })
  }
}
