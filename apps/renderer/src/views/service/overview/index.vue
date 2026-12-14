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

const appInfo = ref<AppInfo | null>(null)
const server = ref<ProbeResult>({ state: 'checking' })
const gis = ref<ProbeResult>({ state: 'checking' })
const refreshedAt = ref('')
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
  const body = gis.value.body as { status?: number | null; ms?: number } | undefined
  return body ? `HTTP ${body.status ?? '-'} · 代理耗时 ${body.ms ?? '—'}ms` : '—'
})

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
          <a-descriptions :column="1" size="small" :colon="false">
            <a-descriptions-item label="应用版本">{{ appInfo?.version ?? '—' }}</a-descriptions-item>
            <a-descriptions-item label="Electron / Node">
              {{ appInfo?.electron ?? '—' }} / {{ appInfo?.node ?? '—' }}
            </a-descriptions-item>
            <a-descriptions-item label="平台">{{ appInfo?.platform ?? '—' }}</a-descriptions-item>
            <a-descriptions-item label="数据目录">
              <span class="mono small">{{ appInfo?.userData ?? '—' }}</span>
            </a-descriptions-item>
          </a-descriptions>
        </section>

        <section class="surface panel card">
          <div class="section-title">
            <h2>服务端</h2>
            <StatusDot :tone="tone(server.state)" :label="label(server.state)" />
          </div>
          <p class="endpoint mono small">{{ SERVER_BASE }}/api/v1/hello</p>
          <p class="detail">{{ serverDetail }}</p>
          <p class="muted small">耗时 {{ server.ms ?? '—' }} ms</p>
        </section>

        <section class="surface panel card">
          <div class="section-title">
            <h2>GIS 引擎</h2>
            <StatusDot :tone="tone(gis.state)" :label="label(gis.state)" />
          </div>
          <p class="endpoint mono small">{{ SERVER_BASE }}/api/v1/gis/health（core 代理 {{ GIS_BASE }}）</p>
          <p class="detail">{{ gisDetail }}</p>
          <p class="muted small">耗时 {{ gis.ms ?? '—' }} ms</p>
        </section>
      </div>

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
  gap: var(--space-2);
  min-width: 0;
}

.endpoint {
  margin: 0;
  word-break: break-all;
  color: var(--text-muted);
}

.detail {
  margin: 0;
  font-size: 13px;
  color: var(--text-primary);
  word-break: break-all;
}

.footer {
  margin-top: var(--space-5);
}
</style>
