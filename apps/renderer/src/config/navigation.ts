import type { Component } from 'vue'
import {
  AppstoreOutlined,
  CloudServerOutlined,
  DashboardOutlined,
  DeploymentUnitOutlined,
  EnvironmentOutlined,
  FormOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons-vue'

export interface NavItem {
  /** 路由地址，同时作为菜单 key */
  to: string
  label: string
  icon: Component
}

export interface NavGroup {
  key: string
  label: string
  icon: Component
  items: NavItem[]
}

/**
 * 导航与布局解耦：新项目替换这里的菜单与对应路由即可，不必改 SideNav / Layout。
 *
 * 两个「程序」泾渭分明：`/business` 放业务，`/service` 放服务状态。
 * 业务侧三个示例页只用于演示布局（表格 / 指标 / 表单），接真实业务时替换掉。
 */
export const businessNav: NavGroup[] = [
  {
    key: 'business',
    label: '业务程序',
    icon: AppstoreOutlined,
    items: [
      { to: '/business/tasks', label: '任务列表', icon: UnorderedListOutlined },
      { to: '/business/map', label: '地图', icon: EnvironmentOutlined },
      { to: '/business/dashboard', label: '数据看板', icon: DashboardOutlined },
      { to: '/business/form', label: '表单示例', icon: FormOutlined },
    ],
  },
]

export const serviceNav: NavGroup[] = [
  {
    key: 'service',
    label: '服务管理',
    icon: CloudServerOutlined,
    items: [{ to: '/service/overview', label: '服务概览', icon: DeploymentUnitOutlined }],
  },
]
