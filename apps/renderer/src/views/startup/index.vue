<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Modal } from 'ant-design-vue'
import {
  CheckCircleFilled,
  ClockCircleOutlined,
  CloseCircleFilled,
  ExclamationCircleFilled,
  LoadingOutlined,
  MinusCircleFilled,
  ReloadOutlined,
  SettingOutlined,
} from '@ant-design/icons-vue'
import type { ServiceId, ServiceRuntimeStatus } from '@gis/shared'
import { useServicesStore } from '@/stores/services'
import { useAppStore } from '@/stores/app'
import { desktop } from '@/api/desktop'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'

type Phase = 'waiting' | 'starting' | 'ready' | 'warning' | 'failed' | 'timeout'

// 与 service-manager 中最长启动超时（GeoServer 180s）对齐，避免正常慢启动被误判为超时
const PER_SERVICE_TIMEOUT_MS = 180_000
// 两阶段最坏耗时（MySQL 60s + GeoServer 180s）再留余量
const OVERALL_TIMEOUT_MS = 300_000
const AUTO_ENTER_DELAY_MS = 700

const PHASE_META: Record<Phase, { label: string; color: string }> = {
  waiting: { label: '等待中', color: 'default' },
  starting: { label: '启动中', color: 'blue' },
  ready: { label: '已就绪', color: 'green' },
  warning: { label: '降级可用', color: 'gold' },
  failed: { label: '失败', color: 'red' },
  timeout: { label: '超时', color: 'red' },
}

const route = useRoute()
const router = useRouter()
const services = useServicesStore()
const app = useAppStore()

const setupRequired = computed(() => app.info?.setupRequired === true)
const setupBusy = ref(false)
const setupError = ref<string | null>(null)
const dirMode = ref<'portable' | 'installed'>('portable')
const dirBusy = ref(false)
const portFields: Array<{ id: ServiceId; label: string }> = [
  { id: 'ruoyi', label: 'RuoYi' },
  { id: 'geoserver', label: 'GeoServer' },
]
const ports = reactive<Record<ServiceId, number>>({
  ruoyi: 19000,
  geoserver: 18082,
})

const now = ref(Date.now())
const bootAt = ref(Date.now())
const startingSince = reactive<Record<string, number>>({})
const autoTriggered = ref(false)
const finishing = ref(false)
let ticker: number | undefined
let enterTimer: number | undefined

const redirectTarget = computed(() => {
  const target = route.query.redirect
  return typeof target === 'string' && target.startsWith('/') ? target : '/business'
})

const requiredCount = computed(() => services.startupRequired.length)
const readyCount = computed(
  () =>
    services.startupRequired.filter(
      (service) => service.status === 'running' || service.status === 'degraded'
    ).length
)
const failedRequired = computed(() => services.startupFailed)
const hasWarning = computed(() => services.startupWarnings.length > 0)
const overallTimedOut = computed(
  () => !services.startupReady && now.value - bootAt.value > OVERALL_TIMEOUT_MS
)
const startingNames = computed(() =>
  services.enabled.filter((service) => phase(service) === 'starting').map((service) => service.name)
)

const progressStatus = computed<'success' | 'exception' | 'active'>(() => {
  if (services.startupReady || finishing.value) return 'success'
  if (failedRequired.value.length > 0 || overallTimedOut.value) return 'exception'
  return 'active'
})

function isFailed(service: ServiceRuntimeStatus): boolean {
  return (
    service.status === 'failed' ||
    service.status === 'port-conflict' ||
    service.status === 'not-installed'
  )
}

function isTimedOut(service: ServiceRuntimeStatus): boolean {
  const since = startingSince[service.id]
  const active = service.status === 'starting' || service.status === 'checking'
  return Boolean(since && active && now.value - since > PER_SERVICE_TIMEOUT_MS)
}

function phase(service: ServiceRuntimeStatus): Phase {
  if (isTimedOut(service)) return 'timeout'
  if (service.status === 'running') return 'ready'
  if (service.status === 'degraded') return 'warning'
  if (service.status === 'starting' || service.status === 'checking') return 'starting'
  if (isFailed(service)) return 'failed'
  return 'waiting'
}

function canRetry(service: ServiceRuntimeStatus): boolean {
  const current = phase(service)
  return (
    (current === 'failed' || current === 'timeout') &&
    service.mode !== 'external' &&
    service.installed
  )
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

function elapsedLabel(service: ServiceRuntimeStatus): string {
  const since = startingSince[service.id]
  if (!since) return ''
  return formatElapsed(now.value - since)
}

/** 主进程若未自动拉起服务，启动页兜底触发一次 */
function maybeAutoStart(): void {
  if (!app.info || setupRequired.value) return
  if (autoTriggered.value || !services.loaded || services.startupReady) return
  const required = services.startupRequired
  if (required.length === 0) return
  const untouched = required.every(
    (service) =>
      service.status === 'stopped' ||
      service.status === 'unknown' ||
      service.status === 'not-initialized'
  )
  if (!untouched) return
  autoTriggered.value = true
  void services.runAll('start')
}

async function retryService(id: ServiceId): Promise<void> {
  delete startingSince[id]
  now.value = Date.now()
  await services.run(id, 'start')
}

async function retryFailed(): Promise<void> {
  for (const service of failedRequired.value) delete startingSince[service.id]
  now.value = Date.now()
  await services.runAll('start')
}

async function reload(): Promise<void> {
  await services.fetchAll()
  maybeAutoStart()
}

function openServiceConsole(): void {
  void router.push('/service/overview')
}

function enterNow(): void {
  if (enterTimer) window.clearTimeout(enterTimer)
  void router.replace(redirectTarget.value)
}

/** 必需服务失败/超时后的逃生口：二次确认后本次会话放行 */
function bypassGate(): void {
  Modal.confirm({
    title: '服务尚未就绪，仍要进入主程序？',
    content: '部分业务功能可能不可用。建议先重试失败项，或前往服务管理排查。',
    okText: '仍要进入',
    okType: 'danger',
    cancelText: '继续等待',
    onOk: () => {
      services.bypassStartup()
      if (enterTimer) window.clearTimeout(enterTimer)
      void router.replace(redirectTarget.value)
    },
  })
}

async function loadSetup(): Promise<void> {
  if (!setupRequired.value) return
  dirMode.value = app.info?.dataDirMode ?? 'portable'
  try {
    const snapshot = await desktop.config.get()
    const servicesConfig = snapshot.services.services
    ports.ruoyi = servicesConfig.ruoyi.port
    ports.geoserver = servicesConfig.geoserver.port
  } catch (error) {
    setupError.value = (error as Error).message
  }
}

watch(
  () => setupRequired.value,
  (required) => {
    if (required) void loadSetup()
  },
  { immediate: true }
)

async function applyDirMode(): Promise<void> {
  if (dirBusy.value || dirMode.value === app.info?.dataDirMode) return
  dirBusy.value = true
  setupError.value = null
  try {
    const result = await desktop.app.setDataDirMode(dirMode.value)
    if (!result.ok) setupError.value = result.message ?? '切换数据目录失败'
    // 成功后主进程会重启应用，当前会话无需继续
  } catch (error) {
    setupError.value = (error as Error).message
  } finally {
    dirBusy.value = false
  }
}

async function applySetup(): Promise<void> {
  setupError.value = null
  const values = portFields.map((field) => ports[field.id])
  if (values.some((value) => !Number.isInteger(value) || value < 1024 || value > 65535)) {
    setupError.value = '服务端口需为 1024–65535 的整数'
    return
  }
  if (new Set(values).size !== values.length) {
    setupError.value = '两个服务端口不能重复'
    return
  }

  setupBusy.value = true
  try {
    const probes = await desktop.ports.scan(values)
    const occupied = probes.filter((probe) => !probe.available)
    if (occupied.length > 0) {
      setupError.value = `端口被占用：${occupied.map((probe) => probe.port).join('、')}，请更换后重试`
      return
    }

    const snapshot = await desktop.config.get()
    const next = structuredClone(snapshot.services)
    next.services.ruoyi.port = ports.ruoyi
    next.services.geoserver.port = ports.geoserver
    const saved = await desktop.config.saveServices(next)
    if (!saved.ok) {
      setupError.value = saved.message ?? '保存配置失败'
      return
    }
    const completed = await desktop.app.completeSetup()
    if (!completed.ok) {
      setupError.value = completed.message ?? '保存设置失败'
      return
    }
    // 端口变更需要重建服务定义：保存后重启，由下一次启动自动拉起
    const relaunched = await desktop.app.relaunch()
    if (!relaunched.ok) {
      setupError.value = relaunched.message ?? '重启应用失败'
    }
  } catch (error) {
    setupError.value = (error as Error).message
  } finally {
    setupBusy.value = false
  }
}

watch(
  () => services.statuses,
  (list) => {
    for (const service of list) {
      const active = service.status === 'starting' || service.status === 'checking'
      if (active && !startingSince[service.id]) startingSince[service.id] = Date.now()
      if (!active) delete startingSince[service.id]
    }
    maybeAutoStart()
  },
  { immediate: true, deep: true }
)

watch(
  () => services.startupReady,
  (ready) => {
    if (!ready || finishing.value) return
    // 首启向导未完成前不自动进入业务
    if (setupRequired.value) return
    finishing.value = true
    enterTimer = window.setTimeout(() => {
      void router.replace(redirectTarget.value)
    }, AUTO_ENTER_DELAY_MS)
  },
  { immediate: true }
)

onMounted(() => {
  maybeAutoStart()
  ticker = window.setInterval(() => {
    now.value = Date.now()
    maybeAutoStart()
  }, 1000)
})

onUnmounted(() => {
  if (ticker) window.clearInterval(ticker)
  if (enterTimer) window.clearTimeout(enterTimer)
})
</script>

<template>
  <div class="startup">
    <section v-if="setupRequired" class="startup-card setup-card">
      <header class="startup-head">
        <span class="logo" aria-hidden="true">
          <BrandMark :size="26" />
        </span>
        <div class="head-text">
          <h1>首次启动设置</h1>
          <p>确认数据目录与服务端口，保存后开始启动本地服务。</p>
        </div>
      </header>

      <div class="setup-body">
        <section class="setup-section">
          <h2>数据目录</h2>
          <p class="setup-path mono">{{ app.info?.userDataDir ?? '—' }}</p>
          <a-radio-group v-model:value="dirMode" :disabled="dirBusy">
            <a-radio value="portable">绿色版（程序目录旁）</a-radio>
            <a-radio value="installed">安装版（系统用户目录）</a-radio>
          </a-radio-group>
          <a-button
            v-if="dirMode !== app.info?.dataDirMode"
            type="link"
            size="small"
            :loading="dirBusy"
            @click="applyDirMode"
          >
            应用并重启
          </a-button>
          <p class="setup-hint">
            切换数据目录会重启应用；首次启动尚无业务数据，不会迁移旧数据。
          </p>
        </section>

        <section class="setup-section">
          <h2>服务端口</h2>
          <div class="port-grid">
            <label v-for="field in portFields" :key="field.id" class="port-field">
              <span>{{ field.label }}</span>
              <a-input-number
                v-model:value="ports[field.id]"
                :min="1024"
                :max="65535"
                :controls="false"
                style="width: 100%"
              />
            </label>
          </div>
          <p class="setup-hint">端口需在 1024–65535 且互不重复；保存后由服务编排器校验占用情况。</p>
          <p class="setup-hint">
            首次启动如出现 Windows 防火墙提示，请允许 java 访问本机端口。
          </p>
          <a-alert
            v-if="setupError"
            class="setup-alert"
            type="error"
            show-icon
            :message="setupError"
          />
        </section>
      </div>

      <footer class="startup-actions">
        <a-button type="primary" shape="round" :loading="setupBusy" @click="applySetup">
          保存并启动服务
        </a-button>
      </footer>
    </section>

    <section v-else class="startup-card">
      <header class="startup-head">
        <span class="logo" aria-hidden="true">
          <BrandMark :size="26" gradient />
        </span>
        <div class="head-text">
          <h1>{{ finishing ? '服务已就绪' : '正在初始化服务' }}</h1>
          <p>
            {{
              finishing
                ? '正在进入主程序…'
                : '首次启动需要准备本地依赖服务，完成后会自动进入，请稍候。'
            }}
          </p>
        </div>
        <span class="head-state" :class="finishing ? 'is-done' : 'is-running'">
          <CheckCircleFilled v-if="finishing" />
          <span v-else class="head-state-dot" />
          {{ finishing ? '即将进入' : '启动中' }}
        </span>
      </header>

      <div class="progress-block">
        <div class="progress-meta">
          <div class="progress-copy">
            <span class="progress-count">{{ readyCount }}<span>/{{ requiredCount }}</span></span>
            <span class="progress-label">必需服务已就绪</span>
          </div>
          <span class="progress-percent">{{ services.startupProgress }}%</span>
        </div>
        <a-progress
          :percent="services.startupProgress"
          :status="progressStatus"
          :show-info="false"
          :stroke-width="8"
        />
      </div>

      <div class="alerts">
        <a-alert
          v-if="services.error"
          type="error"
          show-icon
          :message="'无法读取服务状态'"
          :description="services.error"
        />
        <a-alert
          v-else-if="!services.loaded"
          type="info"
          show-icon
          :message="'正在读取服务状态…'"
        />
        <a-alert
          v-else-if="failedRequired.length > 0"
          type="error"
          show-icon
          :message="'部分必需服务启动失败'"
          :description="'主程序已暂停进入。请重试失败项，或前往服务管理查看日志与配置。'"
        />
        <a-alert
          v-else-if="overallTimedOut"
          type="warning"
          show-icon
          :message="'启动耗时超出预期'"
          :description="'可重试失败项，或前往服务管理查看日志。'"
        />
        <a-alert
          v-else-if="hasWarning"
          type="warning"
          show-icon
          :message="'部分必需服务处于降级状态'"
          :description="'可以进入主程序，但相关功能可能受限（例如缺少数据库凭据）。'"
        />
      </div>

      <ul class="service-list">
        <li
          v-for="service in services.enabled"
          :key="service.id"
          class="service-row"
          :class="`phase-${phase(service)}`"
        >
          <span class="state-icon" aria-hidden="true">
            <CheckCircleFilled v-if="phase(service) === 'ready'" />
            <LoadingOutlined v-else-if="phase(service) === 'starting'" spin />
            <ExclamationCircleFilled v-else-if="phase(service) === 'warning'" />
            <CloseCircleFilled
              v-else-if="phase(service) === 'failed' || phase(service) === 'timeout'"
            />
            <MinusCircleFilled v-else />
          </span>
          <div class="service-main">
            <div class="service-title">
              <strong>{{ service.name }}</strong>
              <span v-if="!service.required" class="optional-tag">可选</span>
              <span class="status-chip" :class="`tone-${phase(service)}`">
                <span class="status-dot" />
                {{ PHASE_META[phase(service)].label }}
              </span>
              <span v-if="service.mode === 'external'" class="mode-tag">外部</span>
            </div>
            <p class="service-desc">{{ service.description }}</p>
            <p
              v-if="phase(service) === 'failed' || phase(service) === 'timeout'"
              class="service-error"
            >
              {{
                phase(service) === 'timeout'
                  ? `启动超过 ${PER_SERVICE_TIMEOUT_MS / 1000} 秒未完成`
                  : service.errorMessage || '启动失败'
              }}
            </p>
          </div>
          <div class="service-side">
            <span v-if="service.port" class="endpoint mono">{{ service.host }}:{{ service.port }}</span>
            <span v-if="elapsedLabel(service)" class="elapsed mono">
              <ClockCircleOutlined />
              {{ elapsedLabel(service) }}
            </span>
            <a-button
              v-if="canRetry(service)"
              type="link"
              size="small"
              :loading="Boolean(services.pending[service.id])"
              @click="retryService(service.id)"
            >
              重试
            </a-button>
          </div>
        </li>
        <li v-if="services.loaded && services.enabled.length === 0" class="service-empty">
          当前没有启用的服务，可直接进入主程序。
        </li>
      </ul>

      <footer
        v-if="!finishing && failedRequired.length === 0 && !overallTimedOut"
        class="startup-note"
      >
        <LoadingOutlined spin />
        <span>
          {{
            startingNames.length > 0
              ? `正在等待 ${startingNames.join('、')} 就绪…`
              : '正在启动本地服务，完成后将自动进入主程序'
          }}
        </span>
      </footer>
      <footer v-else class="startup-actions">
        <a-button
          v-if="services.error"
          shape="round"
          :loading="services.loading"
          @click="reload"
        >
          重新读取
        </a-button>
        <a-button
          v-if="failedRequired.length > 0 || overallTimedOut"
          shape="round"
          @click="openServiceConsole"
        >
          <SettingOutlined /> 服务管理
        </a-button>
        <a-button
          v-if="failedRequired.length > 0 || overallTimedOut"
          type="primary"
          shape="round"
          :loading="services.loading"
          @click="retryFailed"
        >
          <ReloadOutlined /> 重试失败项
        </a-button>
        <a-button
          v-if="failedRequired.length > 0 || overallTimedOut"
          danger
          shape="round"
          @click="bypassGate"
        >
          仍要进入
        </a-button>
        <a-button v-if="finishing" type="primary" shape="round" @click="enterNow">
          立即进入
        </a-button>
      </footer>
    </section>
  </div>
</template>

<style scoped lang="scss">
.startup {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
  display: flex;
  justify-content: center;
  padding: clamp(20px, 3vw, 40px);
  position: relative;
  isolation: isolate;
  background:
    radial-gradient(
      360px 360px at 8% 0%,
      color-mix(in srgb, var(--brand-primary) 14%, transparent) 0,
      transparent 70%
    ),
    radial-gradient(
      420px 420px at 100% 100%,
      color-mix(in srgb, #7a8cff 10%, transparent) 0,
      transparent 70%
    );

  &::-webkit-scrollbar {
    width: 0;
    height: 0;
  }
}

.startup-card {
  position: relative;
  z-index: 1;
  width: min(760px, 100%);
  margin: auto 0;
  display: flex;
  flex-direction: column;
  padding: 24px 28px 20px;
  border-radius: var(--radius-xl);
  background: color-mix(in srgb, var(--surface-primary) 94%, transparent);
  border: 1px solid color-mix(in srgb, var(--border-soft) 80%, transparent);
  box-shadow:
    0 24px 80px color-mix(in srgb, #143d2c 12%, transparent),
    0 2px 8px color-mix(in srgb, #143d2c 5%, transparent);
  backdrop-filter: blur(18px);
  animation: startup-card-in 0.3s ease-out both;
}

.startup-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

.logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex: 0 0 auto;
  border-radius: 14px;
  background: linear-gradient(
    135deg,
    var(--brand-soft),
    color-mix(in srgb, var(--brand-soft) 45%, #fff)
  );
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.7),
    0 8px 20px color-mix(in srgb, var(--brand-primary) 16%, transparent);
}

.head-text {
  flex: 1;
  min-width: 0;

  h1 {
    margin: 0;
    font-size: 21px;
    font-weight: 650;
    letter-spacing: -0.3px;
  }

  p {
    margin: 5px 0 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-secondary);
  }
}

.head-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  line-height: 18px;
  color: var(--status-info);
  background: color-mix(in srgb, var(--status-info) 10%, transparent);

  &.is-done {
    color: var(--status-success);
    background: color-mix(in srgb, var(--status-success) 10%, transparent);
  }

  .anticon {
    font-size: 12px;
  }
}

.head-state-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: startup-pulse 1.4s ease-in-out infinite;
}

.progress-block {
  flex: 0 0 auto;
  margin-bottom: var(--space-3);
  padding: 12px 14px 10px;
  border-radius: 16px;
  background: color-mix(in srgb, var(--surface-secondary) 55%, transparent);
  border: 1px solid var(--border-soft);
}

.progress-meta {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: 8px;
}

.progress-copy {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.progress-count {
  font-size: 18px;
  font-weight: 650;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);

  span {
    margin-left: 1px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-muted);
  }
}

.progress-label {
  font-size: 12px;
  color: var(--text-secondary);
}

.progress-percent {
  flex: 0 0 auto;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand-primary);
  background: var(--brand-soft);
}

.progress-block :deep(.ant-progress-bg) {
  background: linear-gradient(90deg, var(--brand-grad-from), var(--brand-grad-to));
}

.alerts {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

.alerts :deep(.ant-alert) {
  border-radius: 12px;
}

.service-list {
  flex: 0 0 auto;
  overflow: visible;
  padding: 0;
  list-style: none;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.service-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 16px;
  background: color-mix(in srgb, var(--surface-secondary) 55%, transparent);
  border: 1px solid color-mix(in srgb, var(--border-soft) 85%, transparent);
  transition: background 0.15s ease, border-color 0.15s ease;

  &.phase-starting {
    background: color-mix(in srgb, var(--status-info) 4%, var(--surface-primary));
    border-color: color-mix(in srgb, var(--status-info) 22%, var(--border-soft));
  }

  &.phase-warning {
    background: color-mix(in srgb, var(--status-warning) 4%, var(--surface-primary));
    border-color: color-mix(in srgb, var(--status-warning) 20%, var(--border-soft));
  }

  &.phase-failed,
  &.phase-timeout {
    background: color-mix(in srgb, var(--status-danger) 4%, var(--surface-primary));
    border-color: color-mix(in srgb, var(--status-danger) 22%, var(--border-soft));
  }
}

.state-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  border-radius: 9px;
  font-size: 15px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--surface-secondary) 80%, transparent);
}

.phase-ready .state-icon {
  color: var(--status-success);
  background: color-mix(in srgb, var(--status-success) 12%, transparent);
}

.phase-starting .state-icon {
  color: var(--status-info);
  background: color-mix(in srgb, var(--status-info) 12%, transparent);
}

.phase-warning .state-icon {
  color: var(--status-warning);
  background: color-mix(in srgb, var(--status-warning) 12%, transparent);
}

.phase-failed .state-icon,
.phase-timeout .state-icon {
  color: var(--status-danger);
  background: color-mix(in srgb, var(--status-danger) 12%, transparent);
}

.service-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.service-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;

  strong {
    font-size: 14px;
    font-weight: 620;
  }
}

.optional-tag,
.mode-tag {
  padding: 0 6px;
  border-radius: 999px;
  border: 1px solid var(--border-soft);
  font-size: 10.5px;
  line-height: 17px;
  color: var(--text-muted);
}

.status-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
  color: var(--text-secondary);
  background: color-mix(in srgb, var(--surface-secondary) 70%, transparent);

  &.tone-ready {
    color: var(--status-success);
    background: color-mix(in srgb, var(--status-success) 10%, transparent);
  }

  &.tone-starting {
    color: var(--status-info);
    background: color-mix(in srgb, var(--status-info) 10%, transparent);
  }

  &.tone-warning {
    color: var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
  }

  &.tone-failed,
  &.tone-timeout {
    color: var(--status-danger);
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
  }

  &.tone-waiting {
    color: var(--text-muted);
  }
}

.status-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.service-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-secondary);
}

.service-error {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--status-danger);
  word-break: break-all;
}

.service-side {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex: 0 0 auto;
  flex-wrap: wrap;
}

.endpoint {
  padding: 2px 8px;
  border-radius: 8px;
  border: 1px solid var(--border-soft);
  background: var(--surface-primary);
  font-size: 11.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.elapsed {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  color: var(--status-info);
  background: color-mix(in srgb, var(--status-info) 10%, transparent);
}

.service-empty {
  padding: var(--space-4);
  text-align: center;
  color: var(--text-secondary);
  font-size: 12.5px;
}

.setup-card {
  overflow: hidden;
}

.setup-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding-right: 2px;
}

.setup-section {
  h2 {
    margin: 0 0 var(--space-2);
    font-size: 14px;
    font-weight: 620;
  }
}

.setup-path {
  margin: 0 0 var(--space-2);
  font-size: 12px;
  color: var(--text-secondary);
  word-break: break-all;
}

.setup-hint {
  margin: var(--space-2) 0 0;
  font-size: 11.5px;
  color: var(--text-muted);
}

.port-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

.port-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-secondary);
}

.setup-alert {
  margin-top: var(--space-3);
}

.startup-note {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: var(--space-3);
  padding-top: 10px;
  border-top: 1px dashed var(--border-soft);
  font-size: 12px;
  color: var(--text-muted);

  .anticon {
    color: var(--status-info);
  }
}

.startup-actions {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-3);
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

@keyframes startup-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.82);
  }
}

@keyframes startup-card-in {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.99);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
</style>
