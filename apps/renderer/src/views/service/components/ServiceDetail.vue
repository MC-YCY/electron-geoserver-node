<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type { HealthCheckResult, LogLevel, ServiceId } from '@gis/shared'
import { formatDuration, isBusyStatus } from '@gis/shared'
import { useServicesStore } from '@/stores/services'
import { desktop } from '@/api/desktop'
import StatusTag from '@/components/StatusTag.vue'
import { MODE_LABEL, formatBytes, formatClock, relativeTime } from '@/utils/format'

const props = withDefaults(
  defineProps<{
    serviceId: ServiceId
    /** 嵌入服务概览时使用：去掉页面级标题与留白 */
    embedded?: boolean
  }>(),
  { embedded: false }
)

const services = useServicesStore()

const emit = defineEmits<{ (event: 'open-logs', id: ServiceId): void }>()

const id = computed(() => props.serviceId)
const service = computed(() => services.byId[id.value] ?? null)

const logs = ref<{ text: string; level: LogLevel; at: string | null }[]>([])
const logMeta = ref<{ filePath: string; exists: boolean; sizeBytes: number; truncated: boolean; hint?: string }>(
  { filePath: '', exists: false, sizeBytes: 0, truncated: false }
)
const level = ref<'all' | LogLevel>('all')
const keyword = ref('')
const loadingLogs = ref(false)
const autoRefresh = ref(false)
const healthBusy = ref(false)
const lastHealth = ref<HealthCheckResult | null>(null)

let timer: number | undefined

const busy = computed(() => (service.value ? isBusyStatus(service.value.status) : false))

const levelOptions = [
  { label: '全部级别', value: 'all' },
  { label: '错误', value: 'error' },
  { label: '警告', value: 'warn' },
  { label: '信息', value: 'info' },
  { label: '调试', value: 'debug' },
]

async function loadLogs(): Promise<void> {
  if (!service.value) return
  loadingLogs.value = true
  try {
    const page = await desktop.logs.read({
      serviceId: id.value,
      level: level.value,
      keyword: keyword.value.trim() || undefined,
      limit: 400,
      tailBytes: 512 * 1024,
    })
    logs.value = page.lines
    logMeta.value = {
      filePath: page.filePath,
      exists: page.exists,
      sizeBytes: page.sizeBytes,
      truncated: page.truncated,
      hint: (page as { hint?: string }).hint,
    }
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loadingLogs.value = false
  }
}

async function runHealth(): Promise<void> {
  healthBusy.value = true
  try {
    const result = await desktop.services.healthCheck(id.value)
    lastHealth.value = result
    await services.fetchAll()
  } finally {
    healthBusy.value = false
  }
}

async function act(action: 'start' | 'stop' | 'restart'): Promise<void> {
  const result = await services.run(id.value, action)
  if (result.ok && !props.embedded) await loadLogs()
}

function enableAuto(): void {
  if (timer) window.clearInterval(timer)
  if (!autoRefresh.value) return
  timer = window.setInterval(() => void loadLogs(), 3000)
}

watch(autoRefresh, () => enableAuto())

onMounted(async () => {
  if (services.statuses.length === 0) await services.fetchAll()
  // 嵌入服务概览时日志由日志页负责，详情不再重复读取
  if (!props.embedded) await loadLogs()
})

onUnmounted(() => {
  if (timer) window.clearInterval(timer)
})

function levelClass(value: LogLevel): string {
  return `lvl-${value}`
}
</script>

<template>
  <div :class="embedded ? 'detail-embed' : 'page'">
    <div class="page-header">
      <div>
        <h1>{{ service?.name ?? '服务详情' }}</h1>
        <p>{{ service?.description ?? '未找到该服务配置' }}</p>
      </div>
      <div class="actions" v-if="service">
        <a-button shape="round" :loading="healthBusy" @click="runHealth">执行健康检查</a-button>
        <a-button
          v-if="service.mode !== 'external' && service.status !== 'running'"
          shape="round"
          :disabled="busy || !service.installed"
          @click="act('start')"
        >
          启动
        </a-button>
        <a-button
          shape="round"
          :disabled="service.mode === 'external' || busy || service.status !== 'running'"
          @click="act('stop')"
        >
          停止
        </a-button>
        <a-button
          type="primary"
          shape="round"
          :disabled="service.mode === 'external' || busy || service.status !== 'running'"
          @click="act('restart')"
        >
          重启
        </a-button>
      </div>
    </div>

    <div v-if="!service" class="surface panel">
      <p class="muted">未找到服务「{{ id }}」。</p>
    </div>

    <template v-else>
      <a-alert
        v-if="service.mode === 'external'"
        class="notice"
        type="info"
        show-icon
        :message="'该服务为外部托管实例'"
        :description="`由系统服务或用户自行启动，本应用只做探测与接管，不会结束该进程。当前地址 ${service.host}:${service.port}。`"
      />

      <a-alert
        v-else-if="!service.installed"
        class="notice"
        type="warning"
        show-icon
        :message="'尚未安装或未配置可执行文件'"
        :description="service.errorMessage ?? '请在「配置」页指定可执行文件路径后重试。'"
      />

      <div class="grid">
        <section class="surface panel">
          <div class="section-title">
            <h2>运行状态</h2>
            <StatusTag :status="service.status" />
          </div>

          <dl class="facts">
            <div>
              <dt>托管模式</dt>
              <dd>{{ MODE_LABEL[service.mode] ?? service.mode }}</dd>
            </div>
            <div>
              <dt>监听地址</dt>
              <dd class="mono">{{ service.host }}:{{ service.port ?? '—' }}</dd>
            </div>
            <div>
              <dt>进程 PID</dt>
              <dd class="mono">{{ service.pid ?? '—' }}</dd>
            </div>
            <div>
              <dt>运行时长</dt>
              <dd class="mono">{{ formatDuration(service.uptimeSeconds) }}</dd>
            </div>
            <div>
              <dt>启动时间</dt>
              <dd>{{ formatClock(service.startedAt) }}</dd>
            </div>
            <div>
              <dt>最近退出码</dt>
              <dd class="mono">{{ service.lastExitCode ?? '—' }}</dd>
            </div>
            <div class="wide">
              <dt>可执行文件</dt>
              <dd class="mono break">{{ service.executablePath ?? '—' }}</dd>
            </div>
            <div class="wide">
              <dt>依赖服务</dt>
              <dd>
                <template v-if="service.dependencies.length === 0">无</template>
                <template v-else>
                  <router-link
                    v-for="dep in service.dependencies"
                    :key="dep"
                    class="dep"
                    :to="`/service/overview?service=${dep}`"
                  >
                    {{ services.byId[dep]?.name ?? dep }}
                  </router-link>
                </template>
              </dd>
            </div>
          </dl>

          <div v-if="service.errorMessage && (service.status === 'failed' || service.status === 'port-conflict')" class="error-box">
            <div class="error-title">最近错误</div>
            <p>{{ service.errorMessage }}</p>
            <span v-if="service.errorCode" class="mono dim">{{ service.errorCode }}</span>
          </div>
        </section>

        <section class="surface panel">
          <div class="section-title">
            <h2>健康检查</h2>
            <span class="sub">{{ relativeTime(service.lastHealthAt) }}</span>
          </div>

          <div v-if="service.health" class="health-card" :class="{ bad: !service.health.ok }">
            <div class="health-head">
              <span class="verdict">{{ service.health.ok ? '健康' : service.health.reachable ? '可达但不可用' : '不可达' }}</span>
              <span class="mono dim">{{ service.health.latencyMs }} ms</span>
            </div>
            <p class="health-detail">{{ service.health.detail }}</p>
            <div class="health-meta mono dim">
              层级 {{ service.health.level }} · 结果码 {{ service.health.code }}
            </div>
          </div>
          <p v-else class="muted small">尚未执行健康检查。</p>

          <div v-if="lastHealth" class="health-card" :class="{ bad: !lastHealth.ok }">
            <div class="health-head">
              <span class="verdict">本次检查结果</span>
              <span class="mono dim">{{ lastHealth.latencyMs }} ms</span>
            </div>
            <p class="health-detail">{{ lastHealth.detail }}</p>
          </div>

          <div class="checks">
            <div class="check-row">
              <span>端口连通</span>
              <span class="mono dim">{{ service.host }}:{{ service.port ?? '—' }}</span>
            </div>
            <div v-if="embedded" class="check-row">
              <span>服务日志</span>
              <a-button type="link" size="small" @click="emit('open-logs', id)">查看日志</a-button>
            </div>
            <div v-else class="check-row">
              <span>日志目录</span>
              <a-button type="link" size="small" @click="desktop.app.revealPath('logs')">打开</a-button>
            </div>
          </div>
        </section>
      </div>

      <section v-if="!embedded" class="surface panel log-panel">
        <div class="section-title">
          <h2>日志</h2>
          <span class="sub mono" :title="logMeta.filePath">
            {{ logMeta.filePath || '暂无日志文件' }}
            <template v-if="logMeta.exists"> · {{ formatBytes(logMeta.sizeBytes) }}</template>
          </span>
        </div>

        <div class="log-toolbar">
          <a-select v-model:value="level" :options="levelOptions" style="width: 120px" @change="loadLogs" />
          <a-input
            v-model:value="keyword"
            placeholder="按关键字过滤"
            allow-clear
            style="width: 220px"
            @press-enter="loadLogs"
          />
          <a-button shape="round" :loading="loadingLogs" @click="loadLogs">刷新</a-button>
          <a-checkbox v-model:checked="autoRefresh">每 3 秒自动刷新</a-checkbox>
          <span class="grow" />
          <span class="dim small">共 {{ logs.length }} 行{{ logMeta.truncated ? '（已截断）' : '' }}</span>
        </div>

        <div v-if="logMeta.hint" class="log-hint">{{ logMeta.hint }}</div>

        <div v-if="logs.length === 0" class="log-empty">
          暂无日志内容。服务启动后，捕获的 stdout / stderr 会写到这里。
        </div>
        <div v-else class="log-view mono" role="log" aria-live="polite">
          <div v-for="(line, index) in logs" :key="index" class="log-line" :class="levelClass(line.level)">
            <span class="log-level">{{ line.level.toUpperCase() }}</span>
            <span class="log-text">{{ line.text }}</span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped lang="scss">
/* 嵌入服务概览时不再承担页面级留白 */
.detail-embed {
  height: 100%;
  overflow-y: auto;
  padding: 0 2px 8px 0;

  .page-header {
    margin-bottom: var(--space-3);
  }

  .page-header h1 {
    font-size: 18px;
  }
}

.notice {
  margin-bottom: var(--space-4);
}

.grid {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

@media (max-width: 1120px) {
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.panel {
  padding: var(--space-5);
}

.facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3) var(--space-5);
  margin: 0;

  > div.wide {
    grid-column: 1 / -1;
  }

  dt {
    font-size: 11px;
    color: var(--text-muted);
    letter-spacing: 0.4px;
  }

  dd {
    margin: 2px 0 0;
    font-size: 13px;
  }
}

.break {
  word-break: break-all;
}

.dep + .dep::before {
  content: '、';
  color: var(--text-muted);
}

.error-box {
  margin-top: var(--space-4);
  padding: 10px 12px;
  border: 1px solid rgba(194, 85, 79, 0.28);
  background: rgba(194, 85, 79, 0.08);
  border-radius: var(--radius-sm);

  .error-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--status-danger);
    margin-bottom: 3px;
  }

  p {
    margin: 0 0 4px;
    font-size: 12.5px;
    color: var(--text-primary);
  }
}

.health-card {
  padding: 10px 12px;
  border: 1px solid var(--brand-border);
  background: var(--brand-softer);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-3);

  &.bad {
    border-color: rgba(201, 138, 46, 0.28);
    background: rgba(201, 138, 46, 0.08);
  }
}

.health-head {
  display: flex;
  align-items: center;
  justify-content: space-between;

  .verdict {
    font-weight: 600;
    font-size: 12.5px;
  }
}

.health-detail {
  margin: 4px 0;
  font-size: 12.5px;
}

.health-meta {
  font-size: 11px;
}

.checks {
  border-top: 1px solid var(--border-soft);
  padding-top: var(--space-3);
}

.check-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
  font-size: 12.5px;
}

.log-panel {
  display: flex;
  flex-direction: column;
}

.log-toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
  margin-bottom: var(--space-3);
}

.log-hint {
  padding: 8px 10px;
  margin-bottom: var(--space-2);
  background: var(--surface-secondary);
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  font-size: 12px;
  color: var(--text-secondary);
}

.log-empty {
  padding: var(--space-6) 0;
  text-align: center;
  color: var(--text-secondary);
  font-size: 12.5px;
  background: var(--surface-secondary);
  border-radius: var(--radius-sm);
}

.log-view {
  max-height: 380px;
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
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.55;

  &:hover {
    background: var(--surface-secondary);
  }
}

.log-level {
  color: var(--text-muted);
  font-size: 10.5px;
  letter-spacing: 0.3px;
  padding-top: 2px;
}

.lvl-error .log-level {
  color: var(--status-danger);
}

.lvl-error .log-text {
  color: var(--status-danger);
}

.lvl-warn .log-level {
  color: var(--status-warning);
}

.lvl-debug .log-text {
  color: var(--text-secondary);
}

.log-text {
  font-size: 12px;
}

.small {
  font-size: 11.5px;
}
</style>
