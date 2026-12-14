export interface AssetCard {
  id: string
  name: string
  kind: '矢量' | '栅格' | '三维'
  features: string
  crs: string
  updatedAt: string
}

/** 图层资源模块的示例数据：列表页与详情页共用 */
export const ASSETS: AssetCard[] = [
  { id: 'L-201', name: '给水管线（主干）', kind: '矢量', features: '12 408 要素', crs: 'EPSG:4547', updatedAt: '12-07 08:55' },
  { id: 'L-198', name: '排水管线（支线）', kind: '矢量', features: '31 762 要素', crs: 'EPSG:4547', updatedAt: '12-06 21:10' },
  { id: 'L-176', name: '2026 年影像镶嵌', kind: '栅格', features: '0.5 m 分辨率', crs: 'EPSG:3857', updatedAt: '12-05 15:02' },
  { id: 'L-165', name: '建筑白模（中心城区）', kind: '三维', features: '8 420 个模型', crs: 'EPSG:4978', updatedAt: '12-04 11:47' },
  { id: 'L-152', name: '行政区划面', kind: '矢量', features: '286 要素', crs: 'EPSG:4490', updatedAt: '12-02 09:20' },
  { id: 'L-140', name: '地形晕渲底图', kind: '栅格', features: '10 m 分辨率', crs: 'EPSG:3857', updatedAt: '11-28 17:36' },
]
