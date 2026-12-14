import net from 'node:net'

export interface PortProbeOptions {
  host?: string
  timeoutMs?: number
}

/**
 * 端口可用性探测：真正尝试 bind，而不是只做 TCP connect。
 * 只探测某一时刻的可用性，启动前必须再次确认（方案 §5.2）。
 */
export function isPortFree(port: number, options: PortProbeOptions = {}): Promise<boolean> {
  const host = options.host ?? '127.0.0.1'
  const timeoutMs = options.timeoutMs ?? 800

  return new Promise((resolve) => {
    let settled = false
    const server = net.createServer()
    server.unref()

    const finish = (free: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      server.removeAllListeners()
      server.close(() => resolve(free))
      // close 回调在未 listen 时也可能不触发，兜底
      setTimeout(() => resolve(free), 50).unref()
    }

    const timer = setTimeout(() => finish(false), timeoutMs)

    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') finish(false)
      else finish(false)
    })
    server.once('listening', () => finish(true))
    server.listen({ port, host, exclusive: true })
  })
}

/** TCP 端口连通性探测（服务是否在监听） */
export function isPortOpen(port: number, options: PortProbeOptions = {}): Promise<boolean> {
  const host = options.host ?? '127.0.0.1'
  const timeoutMs = options.timeoutMs ?? 1200

  return new Promise((resolve) => {
    const socket = new net.Socket()
    let settled = false
    const done = (open: boolean) => {
      if (settled) return
      settled = true
      socket.removeAllListeners()
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
    socket.connect(port, host)
  })
}
