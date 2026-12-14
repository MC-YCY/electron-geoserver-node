import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import type { ServiceId } from '@gis/shared'

interface SecretFile {
  version: number
  entries: Partial<Record<ServiceId, string>>
}

/**
 * 凭据存储（方案 §11.1 / §13.1）。
 * 使用 Electron safeStorage（Windows 下为 DPAPI）加密，绝不明文落盘，
 * 也绝不把密码通过 IPC 广播给渲染层。
 */
export class Secrets {
  private readonly filePath: string
  private entries: Partial<Record<ServiceId, string>> = {}
  private available = true

  constructor(filePath: string) {
    this.filePath = filePath
    this.load()
  }

  /** 启动时探测一次加密可用性；同步接口只返回缓存结果 */
  async probeAvailability(): Promise<void> {
    try {
      const api = safeStorage as unknown as {
        isAsyncEncryptionAvailable?: () => Promise<boolean>
      }
      if (typeof api.isAsyncEncryptionAvailable === 'function') {
        this.available = await api.isAsyncEncryptionAvailable()
      } else {
        this.available = safeStorage.isEncryptionAvailable()
      }
    } catch {
      this.available = false
    }
  }

  private load(): void {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as SecretFile
      if (parsed && typeof parsed.entries === 'object' && parsed.entries) {
        this.entries = parsed.entries
      }
    } catch {
      this.entries = {}
    }
  }

  private persist(): void {
    const payload: SecretFile = { version: 1, entries: this.entries }
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    fs.writeFileSync(this.filePath, JSON.stringify(payload), 'utf8')
  }

  isAvailable(): boolean {
    return this.available
  }

  set(id: ServiceId, plain: string): void {
    if (!this.isAvailable()) {
      throw new Error('当前系统不支持安全存储，无法保存凭据')
    }
    if (plain.length === 0) {
      this.entries[id] = undefined
      this.persist()
      return
    }
    this.entries[id] = safeStorage.encryptString(plain).toString('base64')
    this.persist()
  }

  get(id: ServiceId): string | undefined {
    const cipher = this.entries[id]
    if (!cipher) return undefined
    try {
      return safeStorage.decryptString(Buffer.from(cipher, 'base64'))
    } catch {
      return undefined
    }
  }

  has(id: ServiceId): boolean {
    return Boolean(this.entries[id])
  }

  /** secrets.json 是否已经落盘（用于判断是否为首次启动） */
  hasStore(): boolean {
    return fs.existsSync(this.filePath)
  }

  configured(): Partial<Record<ServiceId, boolean>> {
    const result: Partial<Record<ServiceId, boolean>> = {}
    for (const id of Object.keys(this.entries) as ServiceId[]) {
      result[id] = Boolean(this.entries[id])
    }
    return result
  }
}
