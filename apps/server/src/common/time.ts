/**
 * 时间统一 `yyyy-MM-dd HH:mm:ss`（本地时区）。
 *
 * 与 SQLite 的 `datetime('now','localtime')` 输出同格式 —— 库里既有 Node 写入的值，
 * 也可能有 SQL 写入的值，格式必须一致，否则字符串排序就错了。
 */
export function formatLocalDateTime(date: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ` +
    `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
  )
}
