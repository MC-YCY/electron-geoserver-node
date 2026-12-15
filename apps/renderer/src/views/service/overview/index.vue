<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import StatusDot from '@/components/StatusDot.vue'
import { desktopAvailable, getDesktop } from '@/api/desktop'
import { GIS_BASE, SERVER_BASE, probeGis, probeServer, type ProbeResult } from '@/api/health'

/**
 * 模板首页：三张卡证明三件事
 *   1. 壳起来了（能拿到 app info）
 *   2. 服务端通了（/api/v1/hello）
 *   3. GIS 通了（/health）
 * 探活直接打本地端口，不经 IPC —— 把"服务是否可用"的真相留在一个地方。
 *
 * 卡片字段统一按「label 一行 / value 一行」竖排；value 若是 http 地址或本机路径，
 * 渲染成超链：点击后 http 用系统浏览器打开，本机目录/文件用资源管理器或默认程序打开。
 */
interface AppInfo {
  version: string
  electron: string
  node: string
  platform: string
  isPackaged: boolean
  userData: string
  ports: { server: number; gis: number }
}

interface Field {
  label: string
  value: string
  /** 等宽字体（路径/版本号这类） */
  mono?: boolean
}

const appInfo = ref<AppInfo | null>(null)
const server = ref<ProbeResult>({ state: 'checking' })
const gis = ref<ProbeResult>({ state: 'checking' })
const refreshedAt = ref('')
const openError = ref('')
let timer: ReturnType<typeof setInterval> | null = null

const tone = (state: ProbeResult['state']) =>
  state === 'ok' ? 'success' : state === 'fail' ? 'danger' : 'info'
const label = (state: ProbeResult['state']) =>
  state === 'ok' ? '可用' : state === 'fail' ? '不可用' : '检测中'

const serverDetail = computed(() => {
  const body = server.value.body as { message?: string; version?: string; time?: string } | undefined
  return body?.message ? `${body.message} · v${body.version} · ${body.time}` : (server.value.message ?? '—')
})

const gisDetail = computed(() => {
  if (gis.value.state !== 'ok') return gis.value.message ?? '—'
  const body = gis.value.body as { status?: string; version?: string } | undefined
  return body ? `status=${body.status ?? 'ok'} · v${body.version ?? '—'}` : '—'
})

const shellFields = computed<Field[]>(() => [
  { label: '应用版本', value: appInfo.value?.version ?? '—' },
  { label: 'Electron / Node', value: appInfo.value ? `${appInfo.value.electron} / ${appInfo.value.node}` : '—' },
  { label: '平台', value: appInfo.value?.platform ?? '—' },
  { label: '数据目录', value: appInfo.value?.userData ?? '—', mono: true },
])

const serverFields = computed<Field[]>(() => [
  { label: '检测地址', value: `${SERVER_BASE}/api/v1/hello` },
  { label: '返回信息', value: serverDetail.value },
  { label: '耗时', value: server.value.ms != null ? `${server.value.ms} ms` : '—' },
])

const gisFields = computed<Field[]>(() => [
  { label: '检测地址（独立服务，渲染层直连）', value: `${GIS_BASE}/health` },
  { label: '返回信息', value: gisDetail.value },
  { label: '耗时', value: gis.value.ms != null ? `${gis.value.ms} ms` : '—' },
])

// ---------------------------------------------------------------- 值类型判定 + 打开

const isHttpUrl = (value: string): boolean => /^https?:\/\//i.test(value.trim())
/** 本机路径：盘符路径（C:\ 或 C:/）、UNC（\\server\share）、file:// URL */
const isLocalPath = (value: string): boolean => {
  const v = value.trim()
  return /^file:\/\//i.test(v) || /^[a-zA-Z]:[\\/]/.test(v) || v.startsWith('\\\\')
}

/** 是否渲染成可点击的超链（浏览器模式下本地路径点不了，按普通文本展示） */
const isOpenable = (value: string): boolean => isHttpUrl(value) || (isLocalPath(value) && desktopAvailable)

/** file:// URL → 本机路径（给 shell.openPath 用）；http 地址原样返回 */
function toNativePath(value: string): string {
  const v = value.trim()
  if (!/^file:\/\//i.test(v)) return v
  let pathname = decodeURIComponent(v.replace(/^file:\/\//i, ''))
  if (/^\/[a-zA-Z]:/.test(pathname)) pathname = pathname.slice(1) // /C:/xxx → C:/xxx
  return pathname.replace(/\//g, '\\')
}

function linkHref(value: string): string {
  if (isHttpUrl(value)) return value.trim()
  const v = value.trim()
  return /^file:\/\//i.test(v) ? v : `file:///${v.replace(/\\/g, '/')}`
}

async function openValue(value: string): Promise<void> {
  const raw = value.trim()
  openError.value = ''
  if (isHttpUrl(raw)) {
    if (desktopAvailable) {
      const ok = await getDesktop().app.openExternal(raw)
      if (!ok) openError.value = `无法打开链接：${raw}`
    } else {
      window.open(raw, '_blank', 'noopener,noreferrer')
    }
    return
  }
  if (!isLocalPath(raw)) return
  if (!desktopAvailable) {
    openError.value = '浏览器模式无法打开本机路径，请在桌面程序中点击'
    return
  }
  const target = toNativePath(raw)
  const ok = await getDesktop().app.openPath(target)
  if (!ok) openError.value = `无法打开：${target}（路径可能不存在或没有权限）`
}

async function refresh(): Promise<void> {
  const [s, g] = await Promise.all([probeServer(), probeGis()])
  server.value = s
  gis.value = g
  refreshedAt.value = new Date().toLocaleTimeString()
}

onMounted(async () => {
  if (desktopAvailable) {
    appInfo.value = await getDesktop().app.info()
  }
  await refresh()
  // 10s 轮询：手动停掉某个服务时页面能自己变红，不用点刷新
  timer = setInterval(() => void refresh(), 10_000)
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <main class="page">
    <div class="page-narrow">
      <header class="page-header">
        <div>
          <h1>服务概览</h1>
          <p>壳、服务端、GIS 三个环节的实时状态；业务页的准入也由这里的探活决定。</p>
        </div>
        <div class="actions">
          <a-button size="small" :loading="server.state === 'checking'" @click="refresh">重新检测</a-button>
        </div>
      </header>

      <div class="cards">
        <section class="surface panel card">
          <div class="section-title">
            <h2>桌面壳</h2>
            <StatusDot :tone="appInfo ? 'success' : 'warning'" :label="appInfo ? '已连接' : '浏览器模式'" />
          </div>
          <dl class="fields">
            <div v-for="field in shellFields" :key="field.label" class="field">
              <dt class="field-label">{{ field.label }}</dt>
              <dd class="field-value" :class="{ mono: field.mono }">
                <a
                  v-if="isOpenable(field.value)"
                  class="value-link"
                  :href="linkHref(field.value)"
                  :title="`点击打开：${field.value}`"
                  @click.prevent="openValue(field.value)"
                >
                  {{ field.value }}
                </a>
                <template v-else>{{ field.value }}</template>
              </dd>
            </div>
          </dl>
        </section>

        <section class="surface panel card">
          <div class="section-title">
            <h2>服务端</h2>
            <StatusDot :tone="tone(server.state)" :label="label(server.state)" />
          </div>
          <dl class="fields">
            <div v-for="field in serverFields" :key="field.label" class="field">
              <dt class="field-label">{{ field.label }}</dt>
              <dd class="field-value">
                <a
                  v-if="isOpenable(field.value)"
                  class="value-link"
                  :href="linkHref(field.value)"
                  :title="`点击在浏览器打开：${field.value}`"
                  @click.prevent="openValue(field.value)"
                >
                  {{ field.value }}
                </a>
                <template v-else>{{ field.value }}</template>
              </dd>
            </div>
          </dl>
        </section>

        <section class="surface panel card">
          <div class="section-title">
            <h2>GIS 引擎</h2>
            <StatusDot :tone="tone(gis.state)" :label="label(gis.state)" />
          </div>
          <dl class="fields">
            <div v-for="field in gisFields" :key="field.label" class="field">
              <dt class="field-label">{{ field.label }}</dt>
              <dd class="field-value">
                <a
                  v-if="isOpenable(field.value)"
                  class="value-link"
                  :href="linkHref(field.value)"
                  :title="`点击在浏览器打开：${field.value}`"
                  @click.prevent="openValue(field.value)"
                >
                  {{ field.value }}
                </a>
                <template v-else>{{ field.value }}</template>
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <p v-if="openError" class="open-error">{{ openError }}</p>

      <p class="muted small footer">
        上次检测 {{ refreshedAt || '—' }} · 每 10 秒自动重试 · GIS 未就绪时显示「不可用」属正常（产物未放置或端口被占）
      </p>
    </div>
  </main>
</template>

<style scoped lang="scss">
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: var(--space-4);
}

.card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

/* 统一字段排版：label 一行、value 一行、label2 一行、value2 一行…竖排 */
.fields {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.field-label {
  font-size: 12px;
  line-height: 1.4;
  color: var(--text-muted);
}

.field-value {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--text-primary);
  word-break: break-all;

  &.mono {
    font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
    font-size: 12.5px;
  }
}

.value-link {
  color: var(--brand-primary);
  text-decoration: none;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.open-error {
  margin: var(--space-4) 0 0;
  font-size: 12px;
  color: var(--status-danger, #d4380d);
}

.footer {
  margin-top: var(--space-5);
}
</style>
