/**
 * 路由公共类型：面包屑与 RouteMeta 的类型化扩展。
 * 在这里集中声明后，各业务模块的路由文件都能获得 meta 的类型提示。
 */
export interface Crumb {
  label: string
  to?: string
}

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    breadcrumb?: Crumb[]
    /** 布局级返回入口：标题栏会把它插入面包屑第一位 */
    backTo?: string
    backLabel?: string
  }
}
