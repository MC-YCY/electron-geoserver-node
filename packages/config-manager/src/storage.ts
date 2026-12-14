import fs from 'node:fs/promises'
import path from 'node:path'

/** 原子写入：先写同目录临时文件，再 rename 覆盖，避免半截文件（方案 §11.2） */
export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath)
  await fs.mkdir(dir, { recursive: true })
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`)
  const payload = `${JSON.stringify(data, null, 2)}\n`
  const handle = await fs.open(tmp, 'w')
  try {
    await handle.writeFile(payload, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  try {
    await fs.rename(tmp, filePath)
  } catch (error) {
    await fs.rm(tmp, { force: true })
    throw error
  }
}

export async function readJson<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    return JSON.parse(raw) as T
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return null
    throw error
  }
}

/** 覆盖前保留一份 .bak，便于用户误改后恢复 */
export async function backupFile(filePath: string): Promise<string | null> {
  try {
    await fs.access(filePath)
  } catch {
    return null
  }
  const backup = `${filePath}.bak`
  await fs.copyFile(filePath, backup)
  return backup
}

export async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

/** 判断目录是否可写：绿色版落到 Program Files 时必须提前发现 */
export async function isWritable(dir: string): Promise<boolean> {
  const probe = path.join(dir, `.write-test-${process.pid}`)
  try {
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(probe, 'ok', 'utf8')
    await fs.rm(probe, { force: true })
    return true
  } catch {
    return false
  }
}
