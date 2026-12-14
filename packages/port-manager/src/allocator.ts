export interface AllocateRequest {
  /** 用户期望端口 */
  preferred: number
  /** 候选范围，闭区间 */
  range: { start: number; end: number }
  /** 已被其他服务预留的端口（同一轮启动内），避免互相抢占 */
  reserved?: Iterable<number>
  /** 由调用方注入的可用性判断，便于单测替换 */
  isAvailable: (port: number) => Promise<boolean>
}

export interface AllocateResult {
  port: number
  changed: boolean
  /** 尝试过的端口，便于 UI 说明「默认端口被占用，已改用 3308」 */
  tried: number[]
}

/**
 * 端口分配策略（方案 §5.1 / §11.3）：
 * 1. 优先使用用户指定端口；
 * 2. 不可用且允许自动分配时，在候选范围内顺序寻找；
 * 3. 结果必须持久化，避免每次启动端口漂移。
 * 返回 null 表示范围内无可用端口，调用方应报 port-conflict。
 */
export async function allocatePort(request: AllocateRequest): Promise<AllocateResult | null> {
  const { preferred, range, isAvailable } = request
  const reserved = new Set(request.reserved ?? [])
  const tried: number[] = []

  if (preferred >= range.start && preferred <= range.end) {
    tried.push(preferred)
    if ((await isAvailable(preferred)) && !reserved.has(preferred)) {
      return { port: preferred, changed: false, tried }
    }
  }

  for (let port = range.start; port <= range.end; port += 1) {
    if (port === preferred) continue
    if (reserved.has(port)) continue
    tried.push(port)
    if (await isAvailable(port)) {
      return { port, changed: true, tried }
    }
  }

  return null
}

/** 端口是否在合法区间 */
export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65535
}

export function validatePortRange(range: { start: number; end: number }): boolean {
  return isValidPort(range.start) && isValidPort(range.end) && range.start <= range.end
}
