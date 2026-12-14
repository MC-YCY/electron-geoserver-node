<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import StatusDot from '@/components/StatusDot.vue'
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

const target = computed(() => (typeof route.query.to === 'string' && route.query.to ? route.query.to : '/'))

const serverTone = computed(() => {
  const state = runtime.boot?.server
  if (state === 'ready' || waiting.value === false) return 'success'
  if (state === 'failed') return 'danger'
  return 'info'
})
const gisTone = computed(() => {
  const state = runtime.boot?.gis
  if (state === 'ready') return 'success'
  if (state === 'failed') return 'danger'
  if (state === 'missing') return 'muted'
  return 'info'
})

const gisLabel = computed(() => {
  switch (runtime.boot?.gis) {
    case 'ready':
      return '可用'
    case 'failed':
      return '不可用'
    case 'missing':
      return '未放置产物'
    default:
      return '启动中'
  }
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
  }, 700)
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
  <main class="page">
    <div class="page-narrow startup">
      <div class="surface panel">
        <div class="section-title">
          <h2>正在启动</h2>
          <span class="sub">业务页要等服务端就绪后再进入</span>
        </div>

        <div class="steps">
          <div class="step">
            <StatusDot :tone="serverTone" :label="runtime.serverReady ? '服务端已就绪' : '服务端启动中'" />
            <span class="mono small muted">127.0.0.1:19000 · /api/v1/hello</span>
          </div>
          <div class="step">
            <StatusDot :tone="gisTone" :label="`GIS：${gisLabel}`" />
            <span class="mono small muted">127.0.0.1:18082 · /health（不阻塞进入）</span>
          </div>
        </div>

        <p class="message">{{ runtime.message }}</p>
        <p class="muted small">已等待 {{ runtime.elapsed }}s</p>

        <div class="actions">
          <a-button v-if="failed || runtime.boot?.server === 'failed'" type="primary" @click="retry">重试</a-button>
          <a-button v-else :loading="true" disabled>等待服务端响应</a-button>
        </div>

        <p v-if="runtime.boot?.server === 'failed'" class="failure">
          {{ runtime.boot?.message }}。可检查：`pnpm build:apps` 是否已执行、19000 是否被占用、控制台里 server 的报错。
        </p>
      </div>
    </div>
  </main>
</template>

<style scoped lang="scss">
.startup {
  display: flex;
  align-items: center;
  min-height: 100%;
}

.panel {
  width: 100%;
}

.steps {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

.step {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 10px 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-md);
  background: var(--surface-secondary);
}

.message {
  margin: 0 0 var(--space-1);
  font-size: 13px;
  color: var(--text-primary);
}

.failure {
  margin: var(--space-3) 0 0;
  font-size: 12px;
  color: var(--status-danger);
}

.actions {
  margin-top: var(--space-4);
}
</style>
