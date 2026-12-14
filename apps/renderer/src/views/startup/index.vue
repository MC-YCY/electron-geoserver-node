<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  CheckCircleFilled,
  CloseCircleFilled,
  LoadingOutlined,
  MinusCircleFilled,
  ReloadOutlined,
} from '@ant-design/icons-vue'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'
import { ensureServerReady, retryBoot } from '@/api/runtime'
import { desktopAvailable } from '@/api/desktop'
import { useRuntimeStore } from '@/stores/runtime'

/**
 * 启动页：服务端就绪前唯一可进的页面。
 *
 * 两件事：① 把壳推来的进度显示出来；② 自己轮询业务接口，就绪后自动跳回原目标。
 * 自己轮询而不只信壳的状态，是为了兜住"壳以为好了、其实路由还没挂"的窗口期。
 */
const route = useRoute()
const router = useRouter()
const runtime = useRuntimeStore()

const waiting = ref(true)
const failed = ref(false)

const target = computed(() => {
  const to = route.query.to
  return typeof to === 'string' && to.startsWith('/') ? to : '/business/tasks'
})

type Step = 'waiting' | 'ok' | 'fail' | 'skip'

const serverStep = computed<Step>(() => {
  if (runtime.boot?.server === 'ready') return 'ok'
  if (runtime.boot?.server === 'failed' || failed.value) return 'fail'
  return 'waiting'
})

const gisStep = computed<Step>(() => {
  switch (runtime.boot?.gis) {
    case 'ready':
      return 'ok'
    case 'failed':
      return 'fail'
    case 'missing':
      return 'skip'
    default:
      return 'waiting'
  }
})

const headline = computed(() => {
  if (serverStep.value === 'ok') return '即将进入'
  if (serverStep.value === 'fail') return '服务端未就绪'
  return '正在启动'
})

const subline = computed(() => {
  if (serverStep.value === 'ok') return '服务端已响应，正在进入业务程序'
  if (serverStep.value === 'fail') return runtime.boot?.message ?? '等待超时'
  return runtime.message
})

let disposed = false
let timer: ReturnType<typeof setTimeout> | null = null

async function enterWhenReady(): Promise<void> {
  const ok = await ensureServerReady(30_000)
  if (disposed) return
  if (ok) {
    waiting.value = false
    await router.replace(target.value)
    return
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
  runtime.dispose()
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
            <MinusCircleFilled v-else-if="gisStep === 'skip'" />
            <LoadingOutlined v-else spin />
          </span>
          <span class="step-text">GIS 引擎</span>
          <span class="step-meta mono">127.0.0.1:18082 · 不阻塞进入</span>
        </div>
      </div>

      <a-progress
        :percent="serverStep === 'ok' ? 100 : 60"
        :status="serverStep === 'fail' ? 'exception' : 'active'"
        :show-info="false"
        size="small"
      />

      <footer class="foot">
        <span class="dim small">已等待 {{ runtime.elapsed }}s</span>
        <a-button v-if="serverStep === 'fail'" size="small" type="primary" @click="retry">
          <template #icon><ReloadOutlined /></template>
          重试
        </a-button>
        <span v-else class="dim small">服务端就绪后自动进入</span>
      </footer>

      <p v-if="serverStep === 'fail'" class="hint">
        可检查：<code>pnpm build:apps</code> 是否已执行、19000 是否被占用、终端里 server 的报错。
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
  &.is-skip .step-icon {
    color: var(--status-muted);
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
