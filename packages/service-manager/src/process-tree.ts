import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface TerminateOptions {
  /** 优雅停止等待时间，超时后强制结束 */
  graceMs?: number
  platform?: NodeJS.Platform
}

export interface TerminateResult {
  ok: boolean
  forced: boolean
  detail: string
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 按 PID 结束进程树（方案 §4.2 / §13）。
 * 严禁使用 `taskkill /IM java.exe` 这类按进程名批杀的方式，会误杀用户其他 Java 服务。
 * 只对当前应用持有 PID 的进程执行。
 */
export async function terminateProcessTree(
  pid: number,
  options: TerminateOptions = {}
): Promise<TerminateResult> {
  const graceMs = options.graceMs ?? 5000
  const platform = options.platform ?? process.platform

  if (!isProcessAlive(pid)) {
    return { ok: true, forced: false, detail: '进程已退出' }
  }

  if (platform === 'win32') {
    try {
      // 不带 /F：先请求正常退出（对控制台程序可能直接失败，属预期）
      await execFileAsync('taskkill', ['/PID', String(pid), '/T'], {
        timeout: 3000,
        windowsHide: true,
        shell: false,
      })
    } catch {
      // 忽略，交给超时后的强制结束
    }

    const deadline = Date.now() + graceMs
    while (Date.now() < deadline) {
      if (!isProcessAlive(pid)) {
        return { ok: true, forced: false, detail: '进程已优雅退出' }
      }
      await sleep(150)
    }

    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        timeout: 5000,
        windowsHide: true,
        shell: false,
      })
    } catch (error) {
      const message = (error as Error).message ?? String(error)
      if (!isProcessAlive(pid)) {
        return { ok: true, forced: true, detail: '进程已强制结束' }
      }
      return { ok: false, forced: true, detail: `强制结束失败：${message}` }
    }

    return { ok: !isProcessAlive(pid), forced: true, detail: '进程已强制结束' }
  }

  // 非 Windows：按进程组发送信号
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    return { ok: true, forced: false, detail: '进程已退出' }
  }
  const deadline = Date.now() + graceMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return { ok: true, forced: false, detail: '进程已优雅退出' }
    await sleep(150)
  }
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // 可能已退出
  }
  return { ok: !isProcessAlive(pid), forced: true, detail: '进程已强制结束' }
}
