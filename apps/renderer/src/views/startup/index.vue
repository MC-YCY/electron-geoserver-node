<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  CheckCircleFilled,
  CloseCircleFilled,
  LoadingOutlined,
  ReloadOutlined,
} from '@ant-design/icons-vue'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'
import { retryBoot, waitAllReady } from '@/api/runtime'
import { desktopAvailable } from '@/api/desktop'
import { useRuntimeStore } from '@/stores/runtime'

/**
 * 启动页：**所有服务就绪之前**唯一可进的页面。
 *
 * 两件事：① 把壳推来的进度显示出来；② 自己轮询两个服务的真实接口，
 * 服务端与 GIS 都可用后才自动跳回原目标（任一个没完成就留在本页）。
 * 自己轮询而不只信壳的状态，是为了兜住"壳以为好了、其实比配置晚就绪"的窗口期。
 */
const route = useRoute()
const router = useRouter()
const runtime = useRuntimeStore()

const waiting = ref(true)
const failed = ref(false)
/** 本地真实探测结果：比壳推来的状态更可靠，作为步骤点亮的依据 */
const serverOk = ref(false)
const gisOk = ref(false)

const target = computed(() => {
  const to = route.query.to
  return typeof to === 'string' && to.startsWith('/') ? to : '/business/tasks'
})

type Step = 'waiting' | 'ok' | 'fail'

const serverStep = computed<Step>(() => {
  if (serverOk.value) return 'ok'
  if (failed.value || runtime.boot?.server === 'failed') return 'fail'
  return 'waiting'
})

const gisStep = computed<Step>(() => {
  if (gisOk.value) return 'ok'
  // 产物缺失（services/gis 没放）永远不可能就绪，直接标失败，不用等到超时
  if (failed.value || runtime.boot?.gis === 'failed' || runtime.boot?.gis === 'missing') return 'fail'
  return 'waiting'
})

const allReady = computed(() => serverOk.value && gisOk.value)

const percent = computed(() => {
  if (allReady.value) return 100
  return (serverOk.value ? 50 : 0) + (gisOk.value ? 50 : 0) || 30
})

const headline = computed(() => {
  if (allReady.value) return '即将进入'
  if (serverStep.value === 'fail' || gisStep.value === 'fail') return '服务未就绪'
  return '正在启动'
})

const subline = computed(() => {
  if (allReady.value) return '服务端与 GIS 均已就绪，正在进入业务程序'
  if (serverStep.value === 'fail' && runtime.boot?.server === 'failed') return runtime.boot.message
  if (gisStep.value === 'fail' && runtime.boot?.gis === 'missing') return 'GIS 引擎产物缺失（services/gis 未放置）'
  if (gisStep.value === 'fail' && runtime.boot?.gis === 'failed') return runtime.boot.message ?? 'GIS 引擎未就绪'
  if (serverStep.value === 'fail') return runtime.boot?.message ?? '服务端未就绪'
  if (failed.value) return '等待超时：服务仍未全部就绪'
  if (!serverOk.value && !gisOk.value) return runtime.message
  if (!serverOk.value) return '服务端启动中，等待就绪…'
  return 'GIS 引擎启动中，等待就绪…'
})

let disposed = false
let timer: ReturnType<typeof setTimeout> | null = null

/** 壳已明确判定失败/缺失：继续等也不会好，停下让用户点"重试" */
function bootTerminal(): boolean {
  return (
    runtime.boot?.server === 'failed' ||
    runtime.boot?.server === 'missing' ||
    runtime.boot?.gis === 'failed' ||
    runtime.boot?.gis === 'missing'
  )
}

async function enterWhenReady(): Promise<void> {
  const ok = await waitAllReady({
    totalMs: 120_000,
    intervalMs: 400,
    onTick: (snapshot) => {
      serverOk.value = snapshot.server
      gisOk.value = snapshot.gis
    },
    abort: () => disposed || bootTerminal(),
  })
  if (disposed) return
  if (ok) {
    if (!desktopAvailable) {
      waiting.value = false
      await router.replace(target.value)
      return
    }
    // 有壳：接口能通还不够，必须等壳把两个服务都判成 ready。
    // 否则"旧进程占着端口、壳里新起的服务已 failed"会被误判成就绪，在启动页与业务页之间来回弹。
    const deadline = Date.now() + 3000
    while (!runtime.servicesReady && !bootTerminal() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    if (runtime.servicesReady && !bootTerminal()) {
      waiting.value = false
      await router.replace(target.value)
      return
    }
  }
  failed.value = true
}

function schedule(): void {
  timer = setTimeout(() => {
    if (!disposed) void enterWhenReady()
  }, 600)
}

async function retry(): Promise<void> {
  failed.value = true
  waiting.value = true
  serverOk.value = false
  gisOk.value = false
  await retryBoot()
  failed.value = false
  await enterWhenReady()
}

onMounted(async () => {
  if (desktopAvailable) await runtime.init()
  schedule()
})

onUnmounted(() => {
  disposed = true
  if (timer) clearTimeout(timer)
  // 注意：不在这里 dispose 壳状态的订阅 —— 守卫 / App 的运行中掉线兜底都要靠它；
  // 退订一次后面就收不到 boot 状态了（订阅本身只建一次，进程生命周期内有效）
})
</script>

<template>
  <main class="startup-page">
    <div class="card">
      <div class="brand">
        <span class="logo"><BrandMark :size="26" /></span>
        <span class="brand-text">SA Box</span>
      </div>

      <h1 class="headline">{{ headline }}</h1>
      <p class="subline">{{ subline }}</p>

      <div class="steps">
        <div class="step" :class="`is-${serverStep}`">
          <span class="step-icon">
            <CheckCircleFilled v-if="serverStep === 'ok'" />
            <CloseCircleFilled v-else-if="serverStep === 'fail'" />
            <LoadingOutlined v-else spin />
          </span>
          <span class="step-text">服务端</span>
          <span class="step-meta mono">127.0.0.1:19000</span>
        </div>

        <div class="step" :class="`is-${gisStep}`">
          <span class="step-icon">
            <CheckCircleFilled v-if="gisStep === 'ok'" />
            <CloseCircleFilled v-else-if="gisStep === 'fail'" />
            <LoadingOutlined v-else spin />
          </span>
          <span class="step-text">GIS 引擎</span>
          <span class="step-meta mono">127.0.0.1:18082</span>
        </div>
      </div>

      <a-progress
        :percent="percent"
        :status="allReady ? 'success' : serverStep === 'fail' || gisStep === 'fail' ? 'exception' : 'active'"
        :show-info="false"
        size="small"
      />

      <footer class="foot">
        <span class="dim small">已等待 {{ runtime.elapsed }}s</span>
        <a-button
          v-if="serverStep === 'fail' || gisStep === 'fail'"
          size="small"
          type="primary"
          @click="retry"
        >
          <template #icon><ReloadOutlined /></template>
          重试
        </a-button>
        <span v-else class="dim small">所有服务就绪后自动进入</span>
      </footer>

      <p v-if="serverStep === 'fail' || gisStep === 'fail'" class="hint">
        可检查：<code>pnpm build:apps</code> 是否已执行、19000 / 18082 是否被占用、终端里 server 与 GIS 的报错。
      </p>
    </div>
  </main>
</template>

<style scoped lang="scss">
.startup-page {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-8);
  background: radial-gradient(120% 90% at 50% 0%, var(--brand-softer) 0%, transparent 60%);
}

.card {
  width: 100%;
  max-width: 520px;
  padding: var(--space-8) var(--space-8) var(--space-6);
  border-radius: var(--radius-xl);
  background: var(--surface-primary);
  border: 1px solid var(--border-soft);
  box-shadow: var(--shadow-raised);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--brand-soft);
}

.brand-text {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.3px;
}

.headline {
  margin: 0;
  font-size: 24px;
  font-weight: 680;
  letter-spacing: -0.2px;
}

.subline {
  margin: -8px 0 0;
  font-size: 13px;
  color: var(--text-secondary);
}

.steps {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.step {
  display: grid;
  grid-template-columns: 18px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-soft);
  background: var(--surface-secondary);
  font-size: 13px;

  &.is-ok .step-icon {
    color: var(--status-success);
  }
  &.is-fail .step-icon {
    color: var(--status-danger);
  }
  &.is-waiting .step-icon {
    color: var(--status-info);
  }
}

.step-icon {
  display: inline-flex;
  font-size: 15px;
}

.step-meta {
  font-size: 11.5px;
  color: var(--text-muted);
}

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.hint {
  margin: 0;
  font-size: 12px;
  color: var(--status-danger);

  code {
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--surface-secondary);
  }
}
</style>
