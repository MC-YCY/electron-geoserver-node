/** 地图模块的数据形状：渲染层直接按这个消费 */
export interface MapLayerInfo {
  /** 图层短名（不含工作区），也是 coveragestore 名 */
  name: string
  /** 完整图层名：`sabox:<name>`，WMS 的 layers 参数用这个 */
  layerName: string
  /** 展示名：发布时用原文件名，列表时用图层名 */
  title: string
  /** EPSG:4326 下的包络 [minX, minY, maxX, maxY] */
  bbox: [number, number, number, number]
  crs: string
  /** WMS 服务地址（渲染层直接请求 GIS 的 18082） */
  wmsUrl: string
}

export interface PublishResult {
  workspace: string
  layers: MapLayerInfo[]
  failed: { file: string; message: string }[]
}
