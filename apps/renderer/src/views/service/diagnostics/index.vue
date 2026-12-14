<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons-vue'
import type { DiagnosticReport } from '@gis/shared'
import { useServicesStore } from '@/stores/services'
import { useAppStore } from '@/stores/app'
import { desktop } from '@/api/desktop'
import StatusTag from '@/components/StatusTag.vue'
import { formatClock } from '@/utils/format'

const services = useServicesStore()
const app = useAppStore()

const report = ref<DiagnosticReport | null>(null)
const building = ref(false)
const exporting = ref(false)
const showConfig = ref(false)

const passCount = computed(() => report.value?.checks.filter((c) => c.status === 'pass').length ?? 0)
const warnCount = computed(() => report.value?.checks.filter((c) => c.status === 'warn').length ?? 0)
const failCount = computed(() => report.value?.checks.filter((c) => c.status === 'fail').length ?? 0)

const configJson = computed(() =>
  report.value ? JSON.stringify(report.value.config, null, 2) : ''
)

const columns = [
  { title: '服务', dataIndex: 'name', key: 'name', minWidth: 130 },
  { title: '状态', key: 'status', width: 110 },
  { title: '地址', key: 'address', width: 160 },
  { title: '端口', key: 'port', width: 100 },
  { title: '健康详情', key: 'health', minWidth: 220 },
]

async function build(): Promise<void> {
  building.value = true
  try {
    report.value = await desktop.diagnostics.build()
    await services.fetchAll()
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    building.value = false
  }
}

async function exportReport(): Promise<void> {
  exporting.value = true
  try {
    const result = await desktop.diagnostics.export()
    if (result.ok && result.data) {
      message.success(`诊断包已导出：${result.data}`)
    } else {
      message.error(result.message ?? '导出失败')
    }
  } finally {
    exporting.value = false
  }
}

function checkTone(status: 'pass' | 'warn' | 'fail'): string {
  return status === 'pass' ? 'success' : status === 'warn' ? 'warning' : 'danger'
}

function checkLabel(status: 'pass' | 'warn' | 'fail'): string {
  return status === 'pass' ? '通过' : status === 'warn' ? '警告' : '失败'
}

function portState(port: number | null): string {
  const hit = report.value?.ports.find((p) => p.port === port)
  if (!hit) return '—'
  return hit.available ? '空闲' : '占用'
}

function portColor(port: number | null): string {
  const hit = report.value?.ports.find((p) => p.port === port)
  if (!hit) return 'default'
  return hit.available ? 'green' : 'gold'
}

onMounted(async () => {
  if (services.statuses.length === 0) await services.fetchAll()
  await build()
})
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>诊断与关于</h1>
        <p>收集环境、端口与健康检查结果，用于定位故障。诊断包不含凭据明文，导出前会脱敏校验。</p>
      </div>
      <div class="actions">
        <a-button shape="round" :loading="building" @click="build"><ReloadOutlined />重新诊断</a-button>
        <a-button type="primary" shape="round" :loading="exporting" @click="exportReport">
          <DownloadOutlined />导出诊断包
        </a-button>
      </div>
    </div>

    <div class="summary surface">
      <div class="summary-item tone-success">
        <span class="num mono">{{ passCount }}</span>
        <span class="label">通过</span>
      </div>
      <div class="summary-item tone-warning">
        <span class="num mono">{{ warnCount }}</span>
        <span class="label">警告</span>
      </div>
      <div class="summary-item tone-danger">
        <span class="num mono">{{ failCount }}</span>
        <span class="label">失败</span>
      </div>
      <div class="summary-meta dim small">生成于 {{ formatClock(report?.generatedAt) }}</div>
    </div>

    <div class="grid">
      <section class="surface panel">
        <div class="section-title"><h2>环境检查</h2></div>
        <ul class="check-list">
          <li v-for="(check, index) in report?.checks ?? []" :key="index" class="check-item">
            <a-tag :color="checkTone(check.status) === 'success' ? 'green' : checkTone(check.status) === 'warning' ? 'gold' : 'red'">
              {{ checkLabel(check.status) }}
            </a-tag>
            <div class="check-body">
              <span class="check-name">{{ check.name }}</span>
              <span class="check-detail mono dim">{{ check.detail }}</span>
            </div>
          </li>
          <li v-if="!report" class="check-empty">正在收集诊断信息…</li>
        </ul>
      </section>

      <aside class="stack">
        <section class="surface panel">
          <div class="section-title"><h2>运行环境</h2></div>
          <dl class="facts">
            <div>
              <dt>桌面版本</dt>
              <dd class="mono">{{ app.info?.appVersion ?? '—' }}</dd>
            </div>
            <div>
              <dt>Electron</dt>
              <dd class="mono">{{ app.info?.electronVersion ?? '—' }}</dd>
            </div>
            <div>
              <dt>Chromium</dt>
              <dd class="mono">{{ app.info?.chromeVersion ?? '—' }}</dd>
            </div>
            <div>
              <dt>Node</dt>
              <dd class="mono">{{ app.info?.nodeVersion ?? '—' }}</dd>
            </div>
            <div>
              <dt>平台</dt>
              <dd class="mono">{{ app.info?.platform ?? '—' }}</dd>
            </div>
            <div>
              <dt>运行模式</dt>
              <dd>{{ app.info?.dataDirMode === 'portable' ? '绿色版' : '安装版' }}</dd>
            </div>
          </dl>
        </section>

        <section class="surface panel">
          <div class="section-title"><h2>组件版本与许可</h2></div>
          <ul class="license-list">
            <li><span>Electron</span><span class="mono dim">MIT</span></li>
            <li><span>Vue 3 / Ant Design Vue</span><span class="mono dim">MIT</span></li>
            <li><span>MySQL Community</span><span class="mono dim">GPLv2</span></li>
            <li><span>Redis 兼容发行版</span><span class="mono dim">待许可确认</span></li>
            <li><span>GeoServer</span><span class="mono dim">GPL-2.0</span></li>
            <li><span>RuoYi-Vue</span><span class="mono dim">MIT</span></li>
          </ul>
          <p class="hint dim">
            第三方二进制必须在打包前锁定精确版本、SHA256 与许可证文件，见 packaging 清单。
          </p>
        </section>
      </aside>
    </div>

    <section class="surface panel">
      <div class="section-title"><h2>服务与端口</h2></div>
      <a-table
        :scroll="{ x: 720 }"
        :data-source="report?.services ?? []"
        :columns="columns"
        :pagination="false"
        row-key="id"
        size="middle"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <StatusTag :status="record.status" />
          </template>
          <template v-else-if="column.key === 'address'">
            <span class="mono">{{ record.host }}:{{ record.port ?? '—' }}</span>
          </template>
          <template v-else-if="column.key === 'port'">
            <a-tag :color="portColor(record.port)">{{ portState(record.port) }}</a-tag>
          </template>
          <template v-else-if="column.key === 'health'">
            <span class="small">{{ record.health?.detail ?? record.errorMessage ?? '—' }}</span>
          </template>
        </template>
      </a-table>
    </section>

    <section class="surface panel">
      <div class="section-title">
        <h2>配置快照</h2>
        <a-button type="link" size="small" @click="showConfig = !showConfig">
          {{ showConfig ? '收起' : '展开' }}
        </a-button>
      </div>
      <p class="dim small">
        已脱敏，密码与凭据不包含在内。用于确认实际生效的端口与路径。
      </p>
      <pre v-if="showConfig" class="config mono">{{ configJson }}</pre>
    </section>
  </div>
</template>

<style scoped lang="scss">
.summary {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-5);
  margin-bottom: var(--space-4);
}

.summary-item {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding-right: var(--space-4);
  border-right: 1px solid var(--border-soft);

  .num {
    font-size: 19px;
    font-weight: 650;
  }

  .label {
    font-size: 12px;
    color: var(--text-secondary);
  }

  &.tone-success .num {
    color: var(--status-success);
  }
  &.tone-warning .num {
    color: var(--status-warning);
  }
  &.tone-danger .num {
    color: var(--status-danger);
  }
}

.summary-meta {
  margin-left: auto;
}

.grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

@media (max-width: 1180px) {
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.panel {
  padding: var(--space-4) var(--space-5) var(--space-5);
  margin-bottom: var(--space-4);
}

.check-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.check-item {
  display: flex;
  gap: var(--space-3);
  align-items: flex-start;
  padding: 8px 0;
  border-top: 1px solid var(--border-soft);

  &:first-child {
    border-top: 0;
  }
}

.check-body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.check-name {
  font-size: 12.5px;
  font-weight: 500;
}

.check-detail {
  font-size: 11.5px;
  word-break: break-all;
}

.check-empty {
  padding: var(--space-4) 0;
  color: var(--text-secondary);
  font-size: 12.5px;
}

.facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3) var(--space-4);
  margin: 0;

  dt {
    font-size: 11px;
    color: var(--text-muted);
  }

  dd {
    margin: 2px 0 0;
    font-size: 12.5px;
  }
}

.license-list {
  list-style: none;
  margin: 0;
  padding: 0;

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 0;
    border-top: 1px solid var(--border-soft);
    font-size: 12.5px;

    &:first-child {
      border-top: 0;
    }
  }
}

.hint {
  margin: var(--space-3) 0 0;
  font-size: 11.5px;
  line-height: 1.7;
}

.config {
  margin: var(--space-3) 0 0;
  padding: 12px;
  max-height: 320px;
  overflow: auto;
  background: var(--surface-sunken);
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  font-size: 11.5px;
  line-height: 1.6;
}

.small {
  font-size: 11.5px;
}
</style>
