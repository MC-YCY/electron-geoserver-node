import { theme } from 'ant-design-vue'
import type { ThemeConfig } from 'ant-design-vue/es/config-provider/context'

const brand = '#448a63'
const brandStrong = '#397453'
const brandLight = '#7fc9a6'
const brandLightStrong = '#93d2b4'

const fontFamily =
  "'Segoe UI', 'Microsoft YaHei', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif"

/**
 * 把 theme-spring.less 的设计令牌翻译成 Ant Design Vue 的主题。
 * 暗色跟随系统：启用 darkAlgorithm，并同步收紧容器 / 边框 / 菜单颜色。
 * 注：组件级 token 名称以 ant-design-vue v4 为准（与 React 版 AntD 有差异）。
 */
export function buildAntdTheme(dark: boolean): ThemeConfig {
  return {
    algorithm: dark ? [theme.darkAlgorithm] : [theme.defaultAlgorithm],
    token: {
      colorPrimary: dark ? brandLight : brand,
      colorInfo: dark ? brandLight : brand,
      colorLink: dark ? '#8ecfb1' : '#3d7c59',
      colorSuccess: dark ? brandLight : brand,
      colorWarning: dark ? '#e0b062' : '#c98a2e',
      colorError: dark ? '#e08a84' : '#c2554f',
      colorTextBase: dark ? '#e8f1ea' : '#1e3028',
      colorBgBase: dark ? '#0a1210' : '#f8fcf9',
      colorBgContainer: dark ? '#1c2421' : '#fefefe',
      colorBgElevated: dark ? '#212a27' : '#ffffff',
      colorBgLayout: dark ? '#0a1210' : '#f8fcf9',
      colorBorder: dark ? 'rgba(255,255,255,0.14)' : 'rgba(30,48,40,0.12)',
      colorBorderSecondary: dark ? 'rgba(255,255,255,0.08)' : 'rgba(30,48,40,0.07)',
      borderRadius: 10,
      borderRadiusLG: 16,
      borderRadiusSM: 8,
      fontFamily,
      fontSize: 13,
      controlHeight: 34,
      controlHeightSM: 28,
      wireframe: false,
      boxShadow: '0 10px 30px rgba(27,43,36,0.12)',
      boxShadowSecondary: '0 8px 24px rgba(27,43,36,0.08)',
    },
    components: {
      Layout: {
        colorBgHeader: 'transparent',
        colorBgBody: 'transparent',
        colorBgTrigger: 'transparent',
      },
      Menu: {
        colorItemBg: 'transparent',
        colorSubItemBg: 'transparent',
        radiusItem: 10,
        itemMarginInline: 8,
        colorItemText: dark ? 'rgba(232,241,234,0.74)' : 'rgba(30,48,40,0.74)',
        colorItemTextHover: dark ? '#e8f1ea' : '#1e3028',
        colorItemTextSelected: dark ? brandLightStrong : brandStrong,
        colorItemBgHover: dark ? 'rgba(255,255,255,0.06)' : 'rgba(68,138,99,0.07)',
        colorItemBgSelected: dark ? 'rgba(127,201,166,0.16)' : 'rgba(68,138,99,0.12)',
        colorGroupTitle: dark ? 'rgba(232,241,234,0.4)' : 'rgba(30,48,40,0.4)',
      },
      Card: {
        borderRadiusLG: 18,
        paddingLG: 22,
      },
      Tag: {
        borderRadiusSM: 8,
      },
      Alert: {
        borderRadiusLG: 14,
      },
      Input: {
        borderRadius: 10,
      },
      Select: {
        borderRadius: 10,
      },
    },
  }
}
