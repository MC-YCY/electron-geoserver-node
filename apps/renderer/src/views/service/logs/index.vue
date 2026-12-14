<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { message } from 'ant-design-vue'
import { CopyOutlined, FolderOpenOutlined, ReloadOutlined } from '@ant-design/icons-vue'
import type { LogLevel, ServiceId } from '@gis/shared'
import { useServicesStore } from '@/stores/services'
import { desktop } from '@/api/desktop'
import { formatBytes, formatClock } from '@/utils/format'

const route = useRoute()
const services = useServicesStore()

const serviceId = ref<ServiceId>('ruoyi')
const level = ref<'all' | LogLevel>('all')
const keyword = ref('')
const limit = ref(500)
const loading = ref(false)
const autoRefresh = ref(false)
const lines = ref<{ text: string; level: LogLevel; at: string | null }[]>([])
const meta = ref({ filePath: '', exists: false, sizeBytes: 0, truncated: false, hint: '' })
const readAt = ref<string | null>(null)
let timer: number | undefined

const serviceOptions = computed(() => services.statuses.map((s) => ({ label: s.name, value: s.id })))

const levelOptions = [
  { label: '全部级别', value: 'all' },
  { label: '错误', value: 'error' },
  { label: '警告', value: 'warn' },
  { label: '信息', value: 'info' },
  { label: '调试', value: 'debug' },
]

const limitOptions = [200, 500, 1000, 2000].map((value) => ({
  label: `最近 ${value} 行`,
  value,
}))

async function load(): Promise<void> {
  loading.value = true
  try {
    const page = await desktop.logs.read({
      serviceId: serviceId.value,
      level: level.value,
      keyword: keyword.value.trim() || undefined,
      limit: limit.value,
    })
    lines.value = page.lines
    meta.value = {
      filePath: page.filePath,
      exists: page.exists,
      sizeBytes: page.sizeBytes,
      truncated: page.truncated,
      hint: (page as { hint?: string }).hint ?? '',
    }
    readAt.value = new Date().toISOString()
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

function schedule(): void {
  if (timer) window.clearInterval(timer)
  if (!autoRefresh.value) return
  timer = window.setInterval(() => void load(), 3000)
}

watch(autoRefresh, schedule)
watch(serviceId, () => void load())
watch(
  () => route.query.service,
  (next) => {
    if (typeof next === 'string' && services.byId[next]) serviceId.value = next as ServiceId
  }
)

onMounted(async () => {
  if (services.statuses.length === 0) await services.fetchAll()
  const fromQuery = route.query.service
  if (typeof fromQuery === 'string' && services.byId[fromQuery]) {
    serviceId.value = fromQuery as ServiceId
  } else if (services.statuses.length > 0) {
    serviceId.value = services.statuses[0].id
  }
  await load()
})

onUnmounted(() => {
  if (timer) window.clearInterval(timer)
})

async function copyAll(): Promise<void> {
  try {
    await navigator.clipboard.writeText(lines.value.map((l) => l.text).join('\n'))
    message.success('已复制当前筛选结果')
  } catch {
    message.error('复制失败，请手动选择文本')
  }
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>日志</h1>
        <p>按服务、级别与关键字检索日志。大文件只读取末尾片段，避免界面卡顿。</p>
      </div>
      <div class="actions">
        <a-button shape="round" :loading="loading" @click="load"><ReloadOutlined />刷新</a-button>
        <a-button shape="round" @click="copyAll"><CopyOutlined />复制结果</a-button>
        <a-button shape="round" @click="desktop.app.revealPath('logs')"><FolderOpenOutlined />打开日志目录</a-button>
      </div>
    </div>

    <div class="surface panel">
      <div class="toolbar">
        <a-select v-model:value="serviceId" :options="serviceOptions" style="width: 170px" />
        <a-select v-model:value="level" :options="levelOptions" style="width: 120px" @change="load" />
        <a-input
          v-model:value="keyword"
          placeholder="关键字，例如 ERROR、port、Exception"
          allow-clear
          style="width: 260px"
          @press-enter="load"
        />
        <a-select v-model:value="limit" :options="limitOptions" style="width: 130px" @change="load" />
        <a-checkbox v-model:checked="autoRefresh">自动刷新</a-checkbox>
        <span class="grow" />
        <span class="dim small">
          {{ lines.length }} 行 · {{ formatBytes(meta.sizeBytes) }} · 读取于 {{ formatClock(readAt) }}
        </span>
      </div>

      <div class="file-row mono small dim" :title="meta.filePath">
        {{ meta.filePath || '暂无日志文件' }}
        <span v-if="meta.truncated"> · 结果已截断</span>
      </div>

      <div v-if="meta.hint && lines.length > 0" class="hint">{{ meta.hint }}</div>

      <div v-if="loading && lines.length === 0" class="empty">正在读取日志…</div>
      <div v-else-if="lines.length === 0" class="empty">
        <p>{{ meta.hint || '没有符合条件的日志，请放宽筛选条件后重试。' }}</p>
        <p class="empty-sub">
          本应用只捕获自己拉起的服务的 stdout / stderr；系统服务自带的日志请到对应数据目录查看。
        </p>
      </div>
      <div v-else class="log-view mono" role="log">
        <div v-for="(line, index) in lines" :key="index" class="log-line" :class="`lvl-${line.level}`">
          <span class="lvl">{{ line.level.toUpperCase() }}</span>
          <span class="text">{{ line.text }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.panel {
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
  margin-bottom: var(--space-3);
}

.file-row {
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--border-soft);
  margin-bottom: var(--space-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hint {
  padding: 8px 10px;
  margin-bottom: var(--space-3);
  background: var(--surface-secondary);
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  font-size: 12px;
  color: var(--text-secondary);
}

.empty {
  padding: var(--space-8) var(--space-5);
  text-align: center;
  color: var(--text-secondary);
  font-size: 12.5px;
  background: var(--surface-secondary);
  border-radius: var(--radius-sm);

  p {
    margin: 0;
  }

  .empty-sub {
    margin-top: var(--space-2);
    font-size: 11.5px;
    color: var(--text-muted);
  }
}

.log-view {
  flex: 1;
  min-height: 0;
  max-height: calc(100vh - 320px);
  overflow: auto;
  background: var(--surface-sunken);
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  padding: 8px 0;
}

.log-line {
  display: grid;
  grid-template-columns: 56px 1fr;
  gap: 8px;
  padding: 1px 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;

  &:hover {
    background: var(--surface-secondary);
  }
}

.lvl {
  font-size: 10.5px;
  color: var(--text-muted);
  padding-top: 2px;
}

.text {
  font-size: 12px;
}

.lvl-error .lvl {
  color: var(--status-danger);
}

.lvl-error .text {
  color: var(--status-danger);
}

.lvl-warn .lvl {
  color: var(--status-warning);
}

.lvl-debug .text {
  color: var(--text-secondary);
}

.small {
  font-size: 11.5px;
}
</style>
