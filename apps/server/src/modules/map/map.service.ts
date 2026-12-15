import { Injectable } from '@nestjs/common'
import { promises as fs, statSync } from 'node:fs'
import path from 'node:path'
import { ApiException } from '../../common/api-exception.filter'
import type { MapLayerInfo, PublishResult } from './map.types'

/** 与 GIS 引擎交互的配置：默认值对得上壳注入的 18082 / admin:geoserver，可用环境变量覆盖 */
const gisBase = (): string => (process.env.GIS_BASE_URL ?? 'http://127.0.0.1:18082').replace(/\/+$/, '')
const gisPublic = (): string => (process.env.GIS_PUBLIC_URL ?? gisBase()).replace(/\/+$/, '')
const gisUser = (): string => process.env.GIS_USER ?? 'admin'
const gisPassword = (): string => process.env.GIS_PASSWORD ?? 'geoserver'

/** 发布到的 GIS 工作区（与 GIS 里其它数据隔离；删除重建都在这个工作区内进行） */
export const MAP_WORKSPACE = 'sabox'

interface GisLayer {
  name?: string
  type?: string
  bbox?: number[]
  crs?: string
}

interface GisUpload {
  coverage?: string
  layer?: string
  bbox?: number[]
  crs?: string
}

interface GisLayersResponse {
  layers?: { layer?: GisLayer | GisLayer[] }
}

const asArray = <T>(value: T | T[] | undefined): T[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]

/**
 * 把「本机目录里的 GeoTIFF」发布成可用的 WMS 图层。
 *
 * 走的都是 geoserver-ts 原生 REST：
 *   POST   /rest/workspaces                                    建工作区（已存在返回 409，视为成功）
 *   DELETE /rest/workspaces/<ws>/coveragestores/<store>?recurse=true  重复发布时先删旧存储
 *   PUT    /rest/workspaces/<ws>/coveragestores/<store>/file.geotiff  上传栅格并自动建 Coverage + 图层
 *   GET    /rest/layers                                        列图层（恢复到页面时用）
 */
@Injectable()
export class MapService {
  async listLayers(): Promise<MapLayerInfo[]> {
    const data = await this.gisFetchJson<GisLayersResponse>('/geoserver/rest/layers').catch((error: Error) => {
      throw new ApiException(503, 'GIS_UNAVAILABLE', `GIS 引擎不可用：${error.message}`)
    })
    const list = asArray(data.layers?.layer)
    return list
      .filter((layer) => layer.name?.startsWith(`${MAP_WORKSPACE}:`) && (layer.type ?? '').toUpperCase() === 'RASTER')
      .map((layer) => this.toInfo(layer.name!, layer.name!.split(':')[1] ?? layer.name!, layer.bbox, layer.crs))
  }

  async publishDirectory(dir: string): Promise<PublishResult> {
    const directory = this.assertDirectory(dir)
    const entries = await fs.readdir(directory, { withFileTypes: true })
    const tifs = entries
      .filter((entry) => entry.isFile() && /\.tiff?$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b))

    if (tifs.length === 0) {
      throw new ApiException(400, 'NO_TIF', '该目录下没有 .tif / .tiff 文件，请换一个目录')
    }

    await this.ensureWorkspace()

    const layers: MapLayerInfo[] = []
    const failed: PublishResult['failed'] = []
    const usedNames = new Set<string>()

    for (const file of tifs) {
      const name = uniqueName(slugify(file), usedNames)
      try {
        await this.deleteStore(name)
        const buffer = await fs.readFile(path.join(directory, file))
        const response = await this.gisFetch(`/geoserver/rest/workspaces/${MAP_WORKSPACE}/coveragestores/${encodeURIComponent(name)}/file.geotiff`, {
          method: 'PUT',
          headers: { 'content-type': 'image/tiff' },
          body: new Uint8Array(buffer),
        })
        if (!response.ok) {
          throw new Error(`GIS 返回 HTTP ${response.status}：${await readErrorBody(response)}`)
        }
        const data = (await response.json()) as { upload?: GisUpload }
        const upload = data.upload
        if (!upload?.layer) throw new Error('GIS 未返回图层信息')
        const layerName = `${MAP_WORKSPACE}:${upload.layer}`
        layers.push(this.toInfo(layerName, file, upload.bbox, upload.crs))
      } catch (error) {
        failed.push({ file, message: describeError(error) })
      }
    }

    if (layers.length === 0) {
      throw new ApiException(502, 'PUBLISH_FAILED', `发布失败：${failed[0]?.message ?? 'GIS 未响应'}`)
    }

    return { workspace: MAP_WORKSPACE, layers, failed }
  }

  // ---------------------------------------------------------------- 内部工具

  private assertDirectory(dir: unknown): string {
    if (typeof dir !== 'string' || !dir.trim()) {
      throw new ApiException(400, 'BAD_REQUEST', '请先选择 GeoTIFF 所在目录')
    }
    const directory = dir.trim()
    let stat: ReturnType<typeof statSync> | null = null
    try {
      stat = statSync(directory)
    } catch {
      stat = null
    }
    if (!stat) throw new ApiException(400, 'DIR_NOT_FOUND', `目录不存在：${directory}`)
    if (!stat.isDirectory()) throw new ApiException(400, 'NOT_A_DIRECTORY', `不是目录：${directory}`)
    return directory
  }

  private async ensureWorkspace(): Promise<void> {
    const response = await this.gisFetch('/geoserver/rest/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspace: { name: MAP_WORKSPACE } }),
    }).catch((error: Error) => {
      throw new ApiException(503, 'GIS_UNAVAILABLE', `GIS 引擎不可用：${error.message}`)
    })
    // 201 新建 / 409 已存在，都算成功
    if (!response.ok && response.status !== 409) {
      throw new ApiException(502, 'GIS_WORKSPACE_FAILED', `创建工作区失败（HTTP ${response.status}）：${await readErrorBody(response)}`)
    }
  }

  /** 重复发布同一文件：先删旧存储（含 Coverage 与图层），再上传；404 忽略 */
  private async deleteStore(name: string): Promise<void> {
    await this.gisFetch(`/geoserver/rest/workspaces/${MAP_WORKSPACE}/coveragestores/${encodeURIComponent(name)}?recurse=true`, {
      method: 'DELETE',
    }).catch(() => undefined)
  }

  private async gisFetch(pathname: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${gisBase()}${pathname}`, {
      ...init,
      headers: {
        Authorization: `Basic ${Buffer.from(`${gisUser()}:${gisPassword()}`).toString('base64')}`,
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(30_000),
    })
  }

  private async gisFetchJson<T>(pathname: string): Promise<T> {
    const response = await this.gisFetch(pathname)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return (await response.json()) as T
  }

  private toInfo(layerName: string, title: string, bbox: number[] | undefined, crs: string | undefined): MapLayerInfo {
    const name = layerName.includes(':') ? layerName.split(':')[1] : layerName
    const safeBbox: [number, number, number, number] =
      bbox && bbox.length >= 4 ? [Number(bbox[0]), Number(bbox[1]), Number(bbox[2]), Number(bbox[3])] : [0, 0, 0, 0]
    return {
      name,
      layerName,
      title,
      bbox: safeBbox,
      crs: crs ?? 'EPSG:4326',
      wmsUrl: `${gisPublic()}/geoserver/${MAP_WORKSPACE}/wms`,
    }
  }
}

/** 目录名 → 合法的 GIS 存储名：只留小写字母数字下划线，数字开头补 `t_` */
function slugify(filename: string): string {
  const base = path.parse(filename).name
  let slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!slug || /^[0-9]/.test(slug)) slug = `t_${slug || 'layer'}`
  return slug
}

function uniqueName(slug: string, used: Set<string>): string {
  let name = slug
  let index = 2
  while (used.has(name)) {
    name = `${slug}_${index}`
    index += 1
  }
  used.add(name)
  return name
}

async function readErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text()
    if (!text) return response.statusText
    try {
      const json = JSON.parse(text) as { error?: { message?: string }; message?: string }
      return json.error?.message ?? json.message ?? text.slice(0, 200)
    } catch {
      return text.slice(0, 200)
    }
  } catch {
    return response.statusText
  }
}

function describeError(error: unknown): string {
  const err = error as { message?: string; name?: string }
  if (err?.name === 'TimeoutError') return '请求 GIS 超时'
  if (err?.message?.includes('fetch failed')) return '无法连接 GIS 引擎（127.0.0.1:18082）'
  return err?.message ?? '未知错误'
}
