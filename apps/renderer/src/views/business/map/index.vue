<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { DeleteOutlined, FileAddOutlined, ReloadOutlined, RocketOutlined } from '@ant-design/icons-vue'
import * as mars3d from 'mars3d'
import 'mars3d/mars3d.css'
import { deleteMapLayer, fetchMapLayers, publishTifFiles, type MapLayerInfo } from '@/api/map'
import { desktopAvailable, getDesktop } from '@/api/desktop'

/**
 * 地图模块：选本机 GeoTIFF 文件 → 服务端调 geoserver-ts REST 发布 → Mars3D 地球叠加 WMS 图层。
 * 已发布图层可勾选显隐、定位，也可删除（同步删掉 GIS 里的存储与图层）。
 *
 * Mars3D 的接入与 冀北/jibei_shuzishaobing_statistics_ui 一致：用 vite-plugin-mars3d（见 vite.config.ts），
 * Cesium 由插件注入成全局脚本（window.Cesium + CESIUM_BASE_URL），mars3d 直接 ESM import；
 * 默认加载三维地球 + 天地图影像/注记底图（Mars3D 内置 token 池）。
 */
const CONTAINER_ID = 'sabox-map-canvas'

interface LayerEntry {
  info: MapLayerInfo
  show: boolean
  /** GIS 只认 EPSG:4326（其它 CRS 会 InvalidCRS），非 4326 的图层只在列表里列出、不叠加 */
  supported: boolean
}

const isSupported = (info: MapLayerInfo): boolean => info.crs.toUpperCase() === 'EPSG:4326'

const baseName = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? filePath

const map = shallowRef<mars3d.Map | null>(null)
const mapReady = ref(false)
/** 已选中的 TIF 文件（原生多选框，可多次选择累加） */
const files = ref<string[]>([])
/** 浏览器调试模式的降级输入：一行一个 TIF 绝对路径 */
const manualPaths = ref('')
/** 正在删除的图层名（layerName），用于按钮 loading */
const deleting = ref('')

const parseManual = (): string[] =>
  manualPaths.value
    .split(/[\r\n;；]+/)
    .map((item) => item.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)

/** 待发布文件：桌面用原生选择结果，浏览器用降级手输 */
const candidateFiles = (): string[] => (desktopAvailable ? files.value : parseManual())
const canPublish = computed(() => candidateFiles().length > 0)
const publishing = ref(false)
const loadingLayers = ref(false)
const errorMsg = ref('')
const noticeMsg = ref('')
const layers = ref<LayerEntry[]>([])

/** WMS 图层实例不进响应式（mars3d 对象内部引用多，代理会拖慢且易出错） */
const wmsLayers = new Map<string, mars3d.layer.ImageLayer>()

function initMap(): void {
  const instance = new mars3d.Map(CONTAINER_ID, {
    scene: {
      center: { lat: 32, lng: 108, alt: 13_000_000, heading: 0, pitch: -90 },
      showSun: true,
      showMoon: true,
      showSkyBox: true,
      showSkyAtmosphere: true,
      fog: true,
      globe: {
        baseColor: '#3f6fd8',
        showGroundAtmosphere: true,
      },
    },
    control: {
      baseLayerPicker: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
    },
    // 默认底图：天地图影像 + 注记（TdtLayer 默认用 mars3d 内置 token 池）
    basemaps: [
      { name: '天地图影像', type: 'tdt', layer: 'img_d', show: true },
      { name: '天地图影像注记', type: 'tdt', layer: 'img_z', show: true },
      { name: '天地图矢量', type: 'tdt', layer: 'vec_d', show: false },
      { name: '天地图矢量注记', type: 'tdt', layer: 'vec_z', show: false },
    ],
  })
  map.value = instance
  mapReady.value = true
}

/**
 * 把已发布的栅格图层变成地球上的叠加层：
 * 按 bbox 向 WMS 要一张 GetMap 图片（EPSG:4326、PNG、透明底），用 ImageLayer 贴到矩形范围上。
 *
 * 不用 WmsLayer（瓦片化）：它默认先要 GetCapabilities，对 geoserver-ts 会一直拿不到瓦片；
 * 而每个 TIF 本来就是「一个矩形范围内的栅格」，一张贴图足够、请求数也可控。
 */
function createWmsLayer(info: MapLayerInfo): mars3d.layer.ImageLayer {
  const [xmin, ymin, xmax, ymax] = info.bbox
  const spanX = Math.max(xmax - xmin, 1e-6)
  const spanY = Math.max(ymax - ymin, 1e-6)
  // 按包络比例取图：宽度固定 1024，高度按比例算并限制在合理范围
  const width = 1024
  const height = Math.min(Math.max(Math.round((width * spanY) / spanX), 64), 2048)
  const params = new URLSearchParams({
    service: 'WMS',
    version: '1.1.1',
    request: 'GetMap',
    layers: info.layerName,
    srs: 'EPSG:4326',
    bbox: `${xmin},${ymin},${xmax},${ymax}`,
    width: String(width),
    height: String(height),
    format: 'image/png',
    transparent: 'true',
  })
  return new mars3d.layer.ImageLayer({
    name: info.layerName,
    url: `${info.wmsUrl}?${params.toString()}`,
    rectangle: { xmin, xmax, ymin, ymax },
    opacity: 0.92,
  })
}

function flyTo(info: MapLayerInfo): void {
  const instance = map.value
  if (!instance) return
  const [xmin, ymin, xmax, ymax] = info.bbox
  const lng = (xmin + xmax) / 2
  const lat = (ymin + ymax) / 2
  const spanMeters = Math.max((xmax - xmin) * 111_000, (ymax - ymin) * 111_000, 2000)
  const alt = Math.min(Math.max(spanMeters * 1.8, 20_000), 20_000_000)
  void instance.setCameraView({ lng, lat, alt, heading: 0, pitch: -75 }, { duration: 1.2 })
}

/** 新增或替换一个 WMS 图层（重发布同名文件时替换旧图层） */
function upsertLayer(info: MapLayerInfo): void {
  const instance = map.value
  const supported = isSupported(info)
  if (supported && instance) {
    const existing = wmsLayers.get(info.layerName)
    if (existing) {
      instance.removeLayer(existing, true)
      wmsLayers.delete(info.layerName)
    }
    const layer = createWmsLayer(info)
    void instance.addLayer(layer)
    wmsLayers.set(info.layerName, layer)
  }
  layers.value = [
    ...layers.value.filter((entry) => entry.info.layerName !== info.layerName),
    { info, show: supported, supported },
  ]
}

function toggleLayer(entry: LayerEntry, show: boolean): void {
  if (!entry.supported) return
  const layer = wmsLayers.get(entry.info.layerName)
  if (layer) layer.show = show
  entry.show = show
}

async function chooseFiles(): Promise<void> {
  if (!desktopAvailable) return
  errorMsg.value = ''
  try {
    const picked = await getDesktop().map.selectTifFiles()
    if (picked.length > 0) {
      // 累加去重：多次选择可攒成一批一起发布
      files.value = [...new Set([...files.value, ...picked])]
    }
  } catch (error) {
    errorMsg.value = (error as Error).message
  }
}

function clearFiles(): void {
  files.value = []
  manualPaths.value = ''
}

/** 删除已发布图层：先删 GIS（失败则不动 UI），成功再从地图与列表移除 */
async function removeLayer(info: MapLayerInfo): Promise<void> {
  deleting.value = info.layerName
  errorMsg.value = ''
  noticeMsg.value = ''
  try {
    await deleteMapLayer(info.name)
    const instance = map.value
    const layer = wmsLayers.get(info.layerName)
    if (layer && instance) instance.removeLayer(layer, true)
    wmsLayers.delete(info.layerName)
    layers.value = layers.value.filter((entry) => entry.info.layerName !== info.layerName)
    noticeMsg.value = `已删除图层 ${info.title}`
  } catch (error) {
    errorMsg.value = `删除失败：${(error as Error).message}`
  } finally {
    deleting.value = ''
  }
}

async function publish(): Promise<void> {
  errorMsg.value = ''
  noticeMsg.value = ''
  const selected = candidateFiles()
  if (selected.length === 0) {
    errorMsg.value = '请先选择 .tif / .tiff 文件'
    return
  }
  if (!map.value) {
    errorMsg.value = '地图尚未初始化完成，请稍候再试'
    return
  }
  publishing.value = true
  try {
    const result = await publishTifFiles(selected)
    for (const info of result.layers) upsertLayer(info)
    const lastSupported = [...result.layers].reverse().find((info) => isSupported(info))
    if (lastSupported) flyTo(lastSupported)

    const unsupported = result.layers.filter((info) => !isSupported(info))
    const parts: string[] = [`已发布 ${result.layers.length} 个图层`]
    if (unsupported.length > 0) {
      parts.push(`${unsupported.length} 个不是 EPSG:4326（${unsupported.map((info) => info.crs).join('、')}），仅列出、不叠加`)
    }
    if (result.failed.length > 0) {
      parts.push(`${result.failed.length} 个失败：${result.failed[0].file}（${result.failed[0].message}）`)
    }
    noticeMsg.value = parts.join('；')
    // 成功的从待发布选择里移除；失败的保留下来方便重试
    const failedNames = new Set(result.failed.map((item) => baseName(item.file)))
    if (desktopAvailable) files.value = files.value.filter((file) => failedNames.has(baseName(file)))
    else manualPaths.value = ''
  } catch (error) {
    errorMsg.value = (error as Error).message
  } finally {
    publishing.value = false
  }
}

async function loadLayers(): Promise<void> {
  if (!map.value) return
  loadingLayers.value = true
  try {
    const result = await fetchMapLayers()
    for (const info of result.layers) upsertLayer(info)
    const firstSupported = result.layers.find((info) => isSupported(info))
    if (firstSupported) flyTo(firstSupported)
  } catch {
    // GIS 未就绪时列表为空即可，不阻断地图本身
  } finally {
    loadingLayers.value = false
  }
}

onMounted(async () => {
  await nextTick()
  try {
    initMap()
  } catch (error) {
    errorMsg.value = `地图初始化失败：${(error as Error).message}`
    return
  }
  void loadLayers()
})

onBeforeUnmount(() => {
  map.value?.destroy()
  map.value = null
  wmsLayers.clear()
  layers.value = []
})
</script>

<template>
  <div class="page map-page">
    <header class="page-header">
      <div>
        <h1>地图</h1>
        <p>选择本机 GeoTIFF 文件，服务端通过 geoserver-ts 发布为 WMS 图层后，在 Mars3D 地球上叠加显示；已发布图层可随时删除。</p>
      </div>
    </header>

    <div class="map-body">
      <aside class="map-side surface">
        <section class="block">
          <h2 class="block-title">发布 GeoTIFF</h2>
          <div class="row">
            <a-button size="small" :disabled="!desktopAvailable" @click="chooseFiles">
              <template #icon><FileAddOutlined /></template>
              选择 TIF 文件
            </a-button>
            <a-button size="small" type="primary" :loading="publishing" :disabled="!canPublish" @click="publish">
              <template #icon><RocketOutlined /></template>
              发布并加载
            </a-button>
          </div>
          <a-textarea
            v-if="!desktopAvailable"
            v-model:value="manualPaths"
            size="small"
            :rows="2"
            placeholder="浏览器模式：一行一个 TIF 文件绝对路径，如 D:/data/dem.tif"
          />
          <p v-if="!desktopAvailable" class="hint">浏览器模式无法弹文件选择框，可手动填写 TIF 文件路径（桌面端支持多选）。</p>
          <div v-if="files.length > 0 && desktopAvailable" class="picked">
            <div class="picked-head">
              <span>已选 {{ files.length }} 个文件</span>
              <button type="button" class="link-btn" @click="clearFiles">清空</button>
            </div>
            <ul class="picked-list">
              <li v-for="file in files" :key="file" :title="file">{{ baseName(file) }}</li>
            </ul>
          </div>
          <a-alert v-if="errorMsg" type="error" show-icon :message="errorMsg" />
          <a-alert v-else-if="noticeMsg" type="success" show-icon :message="noticeMsg" />
        </section>

        <section class="block">
          <div class="block-head">
            <h2 class="block-title">已发布图层</h2>
            <a-button type="text" size="small" :loading="loadingLayers" @click="loadLayers">
              <template #icon><ReloadOutlined /></template>
            </a-button>
          </div>

          <p v-if="layers.length === 0" class="empty">还没有已发布的图层</p>
          <ul v-else class="layer-list">
            <li v-for="entry in layers" :key="entry.info.layerName" class="layer-item">
              <a-checkbox
                :checked="entry.show"
                :disabled="!entry.supported"
                @change="toggleLayer(entry, $event.target.checked)"
              >
                <span class="layer-title" :title="entry.info.title">{{ entry.info.title }}</span>
              </a-checkbox>
              <span class="layer-actions">
                <span
                  v-if="!entry.supported"
                  class="unsupported"
                  :title="`坐标系 ${entry.info.crs}，GIS 只支持 EPSG:4326，无法叠加`"
                >
                  {{ entry.info.crs }}
                </span>
                <button v-else class="locate" type="button" title="定位到该图层" @click="flyTo(entry.info)">
                  定位
                </button>
                <a-popconfirm
                  title="删除已发布的图层？"
                  description="会同时删除 geoserver-ts 里对应的栅格存储与图层"
                  ok-text="删除"
                  cancel-text="取消"
                  @confirm="removeLayer(entry.info)"
                >
                  <button
                    class="remove"
                    type="button"
                    title="删除图层"
                    :disabled="deleting === entry.info.layerName"
                  >
                    <DeleteOutlined />
                  </button>
                </a-popconfirm>
              </span>
            </li>
          </ul>
        </section>

        <p class="foot">底图：天地图影像 + 注记（Mars3D 内置 token）。WMS 图层来自 127.0.0.1:18082。</p>
      </aside>

      <div class="map-stage surface">
        <div :id="CONTAINER_ID" class="map-canvas" />
        <div v-if="!mapReady" class="map-loading">地图初始化中…</div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.map-page {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-bottom: var(--space-6);
}

.map-body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: var(--space-4);
}

.map-side {
  width: 300px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-5);
  overflow-y: auto;
}

.block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.block-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.row {
  display: flex;
  gap: var(--space-2);
}

.hint,
.foot {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.5;
}

.foot {
  margin-top: auto;
}

.empty {
  margin: 0;
  padding: var(--space-3) 0;
  font-size: 12px;
  color: var(--text-muted);
}

.layer-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.layer-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  &:hover {
    background: var(--surface-hover, var(--surface-secondary));
  }
}

.layer-title {
  display: inline-block;
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
  font-size: 12.5px;
}

.picked {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  background: var(--surface-secondary, rgba(0, 0, 0, 0.03));
}

.picked-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary);
}

.link-btn {
  border: none;
  background: transparent;
  color: var(--brand-primary);
  font-size: 12px;
  cursor: pointer;
  padding: 0 2px;
  &:hover {
    text-decoration: underline;
  }
}

.picked-list {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 88px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--text-primary);

  li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.layer-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-muted);
  font-size: 13px;
  cursor: pointer;
  padding: 0;
  &:hover:not(:disabled) {
    color: #d4380d;
    background: rgba(212, 56, 13, 0.08);
  }
  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.locate {
  border: none;
  background: transparent;
  color: var(--brand-primary);
  font-size: 12px;
  cursor: pointer;
  padding: 2px 4px;
  flex-shrink: 0;
  &:hover {
    text-decoration: underline;
  }
}

.unsupported {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--surface-secondary, rgba(0, 0, 0, 0.05));
  color: var(--text-muted);
  font-size: 11px;
  font-family: var(--font-mono, monospace);
}

.map-stage {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  border-radius: var(--radius-lg);
  background: #0b1a33;
}

.map-canvas {
  position: absolute;
  inset: 0;
}

.map-loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #dbe6ff;
  font-size: 13px;
  background: #0b1a33;
}
</style>
