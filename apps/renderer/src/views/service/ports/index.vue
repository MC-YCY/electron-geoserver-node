<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import type { TableColumnsType } from 'ant-design-vue'
import { ReloadOutlined } from '@ant-design/icons-vue'
import type { PortProbeResult } from '@gis/shared'
import { useServicesStore } from '@/stores/services'
import { desktop } from '@/api/desktop'
import { formatClock } from '@/utils/format'

const services = useServicesStore()

interface Row {
  serviceId: string
  serviceName: string
  host: string
  port: number
  mode: string
  result: PortProbeResult | null
}

const rows = ref<Row[]>([])
const scanning = ref(false)
const scannedAt = ref<string | null>(null)

const conflicts = computed(() => rows.value.filter((row) => row.result && !row.result.available))
const externalConflict = computed(() => conflicts.value.filter((row) => row.mode === 'external'))

const columns: TableColumnsType = [
  { title: '服务', key: 'service', width: 150, fixed: 'left' },
  { title: '监听地址', key: 'address', width: 150, fixed: 'left' },
  { title: '端口状态', key: 'state', width: 110 },
  { title: '占用进程', key: 'holder', width: 190, ellipsis: true },
  { title: '进程路径', key: 'path', width: 600, ellipsis: true },
]

function buildRows(): void {
  rows.value = services.enabled
    .filter((s) => s.port !== null)
    .map((s) => ({
      serviceId: s.id,
      serviceName: s.name,
      host: s.host,
      port: s.port as number,
      mode: s.mode,
      result: rows.value.find((row) => row.serviceId === s.id)?.result ?? null,
    }))
}

async function scan(): Promise<void> {
  scanning.value = true
  try {
    buildRows()
    const ports = [...new Set(rows.value.map((row) => row.port))]
    const results = await desktop.ports.scan(ports)
    const map = new Map(results.map((r) => [r.port, r]))
    rows.value = rows.value.map((row) => ({ ...row, result: map.get(row.port) ?? null }))
    scannedAt.value = new Date().toISOString()
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    scanning.value = false
  }
}

function holderText(row: Row): string {
  if (!row.result) return '未检测'
  if (row.result.available) return '空闲'
  return row.result.holders.map((h) => `${h.processName} (PID ${h.pid})`).join('、') || '被占用'
}

/** 端口被本应用自己拉起的服务占用，不算冲突 */
function isOwnedByApp(row: Row): boolean {
  return Boolean(row.result?.holders.some((holder) => holder.ownedByApp))
}

onMounted(async () => {
  if (services.statuses.length === 0) await services.fetchAll()
  buildRows()
  await scan()
})
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>端口与网络</h1>
        <p>检查各服务端口是否可用，识别占用进程。端口只作建议值，最终以配置与实测为准。</p>
      </div>
      <div class="actions">
        <a-button type="primary" shape="round" :loading="scanning" @click="scan">
          <ReloadOutlined />重新检测
        </a-button>
      </div>
    </div>

    <a-alert
      v-if="externalConflict.length > 0"
      class="notice"
      type="info"
      show-icon
      :message="'外部托管服务的端口已被占用是正常现象'"
      :description="`${externalConflict
        .map((r) => r.serviceName)
        .join('、')} 由系统服务或用户自行启动，端口被它自己占用。本应用只做探测，不会结束这些进程。`"
    />

    <div class="surface panel">
      <div class="section-title">
        <h2>配置端口</h2>
        <span class="sub">检测于 {{ formatClock(scannedAt) }}</span>
      </div>

      <a-table
        :data-source="rows"
        :columns="columns"
        :pagination="false"
        :scroll="{ x: 1120 }"
        row-key="serviceId"
        size="middle"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'service'">
            <router-link class="name" :to="`/service/overview?service=${record.serviceId}`">
              {{ record.serviceName }}
            </router-link>
          </template>
          <template v-else-if="column.key === 'address'">
            <span class="mono">{{ record.host }}:{{ record.port }}</span>
          </template>
          <template v-else-if="column.key === 'state'">
            <span v-if="scanning" class="dim">检测中…</span>
            <span v-else-if="!record.result" class="dim">未检测</span>
            <a-tag v-else-if="record.result.available" color="green">空闲</a-tag>
            <a-tag v-else-if="isOwnedByApp(record as Row)" color="blue">本应用占用</a-tag>
            <a-tag v-else color="gold">被占用</a-tag>
          </template>
          <template v-else-if="column.key === 'holder'">
            <span v-if="scanning" class="dim small">检测中…</span>
            <span
              v-else
              class="mono small"
              :title="holderText(record as Row)"
            >
              {{ holderText(record as Row) }}
            </span>
          </template>
          <template v-else-if="column.key === 'path'">
            <span
              class="mono small dim"
              :title="record.result?.holders?.[0]?.executablePath ?? ''"
            >
              {{ record.result?.holders?.[0]?.executablePath ?? '—' }}
            </span>
          </template>
        </template>
      </a-table>
    </div>

    <div class="surface panel notes">
      <div class="section-title"><h2>冲突处理建议</h2></div>
      <ol>
        <li>外部托管服务（MySQL / Redis）端口被占用属正常：说明服务本身在运行。</li>
        <li>本应用托管的服务端口冲突时，先确认占用进程是否为遗留子进程，再决定结束或改端口。</li>
        <li>修改端口请前往「配置」，保存后需要重启对应服务才会生效。</li>
        <li>不允许自动结束未知进程；本应用只会按自己持有的 PID 结束进程树。</li>
        <li>默认只监听 127.0.0.1，如需局域网访问请另行设计认证与访问控制。</li>
      </ol>
    </div>
  </div>
</template>

<style scoped lang="scss">
.notice {
  margin-bottom: var(--space-4);
}

.panel {
  padding: var(--space-4) var(--space-4) var(--space-5);
  margin-bottom: var(--space-4);
}

.name {
  font-weight: 600;
  color: var(--text-primary);

  &:hover {
    color: var(--brand-strong);
  }
}

.small {
  font-size: 11.5px;
}

.notes ol {
  margin: 0;
  padding-left: 18px;
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.9;
}
</style>
