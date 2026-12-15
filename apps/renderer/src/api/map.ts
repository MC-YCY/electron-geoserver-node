import { SERVER_BASE } from './health'

/** 已发布的栅格图层描述（与服务端 map.types.ts 形状一致） */
export interface MapLayerInfo {
  name: string
  layerName: string
  title: string
  bbox: [number, number, number, number]
  crs: string
  wmsUrl: string
}

export interface PublishResult {
  workspace: string
  layers: MapLayerInfo[]
  failed: { file: string; message: string }[]
}

interface ApiError {
  code?: string
  message?: string
}

async function parseError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as ApiError
    return body.message ?? `HTTP ${response.status}`
  } catch {
    return `HTTP ${response.status}`
  }
}

/** 已发布的图层；GIS 未就绪时抛错，由页面展示 */
export async function fetchMapLayers(): Promise<{ workspace: string; layers: MapLayerInfo[] }> {
  const response = await fetch(`${SERVER_BASE}/api/v1/map/layers`)
  if (!response.ok) throw new Error(await parseError(response))
  return (await response.json()) as { workspace: string; layers: MapLayerInfo[] }
}

/** 发布选中的本机 .tif/.tiff 文件（服务端逐个调 GIS REST 上传成图层） */
export async function publishTifFiles(files: string[]): Promise<PublishResult> {
  const response = await fetch(`${SERVER_BASE}/api/v1/map/publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ files }),
  })
  if (!response.ok) throw new Error(await parseError(response))
  return (await response.json()) as PublishResult
}

/** 删除一个已发布图层（服务端删 GIS 对应 coveragestore + Coverage + 图层） */
export async function deleteMapLayer(name: string): Promise<{ name: string }> {
  const response = await fetch(`${SERVER_BASE}/api/v1/map/layers/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  })
  if (!response.ok) throw new Error(await parseError(response))
  return (await response.json()) as { name: string }
}
