/** 本地时间 `yyyy-MM-dd HH:mm:ss`：与前端展示、日志格式统一 */
export function formatLocalDateTime(date: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ` +
    `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
  )
}
