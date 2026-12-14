import type { Component } from 'vue'
import {
  AppstoreOutlined,
  CloudServerOutlined,
  DashboardOutlined,
  DeploymentUnitOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  MedicineBoxOutlined,
  PictureOutlined,
  SettingOutlined,
  ApiOutlined,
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
 * 导航配置与布局解耦：模板复用时，新项目只需替换这里的菜单与路由，
 * 不必改 SideNav / Layout 组件本身。
 */
export const businessNav: NavGroup[] = [
  {
    key: 'business',
    label: '业务程序',
    icon: AppstoreOutlined,
    items: [
      { to: '/business', label: '概览', icon: DashboardOutlined },
      { to: '/business/projects', label: '项目管理', icon: FolderOpenOutlined },
      { to: '/business/layers', label: '图层资源', icon: PictureOutlined },
    ],
  },
]

export const serviceNav: NavGroup[] = [
  {
    key: 'service',
    label: '服务管理',
    icon: CloudServerOutlined,
    items: [
      { to: '/service/overview', label: '服务概览', icon: DeploymentUnitOutlined },
      { to: '/service/logs', label: '日志', icon: FileTextOutlined },
      { to: '/service/ports', label: '端口', icon: ApiOutlined },
      { to: '/service/config', label: '配置', icon: SettingOutlined },
      { to: '/service/diagnostics', label: '诊断', icon: MedicineBoxOutlined },
    ],
  },
]
