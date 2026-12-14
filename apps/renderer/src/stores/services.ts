import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { message } from 'ant-design-vue'
import type { ActionResult, ServiceId, ServiceRuntimeStatus } from '@gis/shared'
import { computeOverallStatus } from '@gis/shared'
import { desktop } from '@/api/desktop'

export const useServicesStore = defineStore('services', () => {
  const statuses = ref<ServiceRuntimeStatus[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const loaded = ref(false)
  const startupBypassed = ref(false)
  const pending = ref<Partial<Record<ServiceId, boolean>>>({})
  let unsubscribe: (() => void) | null = null

  const enabled = computed(() => statuses.value.filter((s) => s.mode !== 'disabled'))
  const overall = computed(() => computeOverallStatus(enabled.value))
  const runningCount = computed(() => enabled.value.filter((s) => s.status === 'running').length)
  const problemCount = computed(
    () =>
      enabled.value.filter(
        (s) => s.status === 'failed' || s.status === 'port-conflict' || s.status === 'degraded'
      ).length
  )
  const byId = computed<Record<string, ServiceRuntimeStatus>>(() =>
    Object.fromEntries(statuses.value.map((s) => [s.id, s]))
  )

  /** 启动闸门：只聚合启用且必需的服务 */
  const startupRequired = computed(() => enabled.value.filter((s) => s.required))
  const startupReady = computed(
    () =>
      loaded.value &&
      !error.value &&
      startupRequired.value.every(
        (s) => s.status === 'running' || s.status === 'degraded'
      )
  )
  const startupFailed = computed(() =>
    startupRequired.value.filter((s) =>
      ['failed', 'port-conflict', 'not-installed'].includes(s.status)
    )
  )
  const startupWarnings = computed(() =>
    startupRequired.value.filter((s) => s.status === 'degraded')
  )
  const startupProgress = computed(() => {
    const total = startupRequired.value.length
    if (total === 0) return 100
    const ready = startupRequired.value.filter(
      (s) => s.status === 'running' || s.status === 'degraded'
    ).length
    return Math.round((ready / total) * 100)
  })

  function apply(next: ServiceRuntimeStatus[]): void {
    statuses.value = next
    error.value = null
  }

  /** 用户确认「仍要进入」后，本次会话内放行启动门禁 */
  function bypassStartup(): void {
    startupBypassed.value = true
  }

  async function fetchAll(options: { refresh?: boolean } = {}): Promise<void> {
    loading.value = true
    try {
      apply(options.refresh ? await desktop.services.refresh() : await desktop.services.list())
    } catch (cause) {
      error.value = (cause as Error).message
    } finally {
      loaded.value = true
      loading.value = false
    }
  }

  function subscribe(): void {
    if (unsubscribe) return
    unsubscribe = desktop.services.onStatusChange((next) => apply(next))
  }

  function dispose(): void {
    unsubscribe?.()
    unsubscribe = null
  }

  async function run(
    id: ServiceId,
    action: 'start' | 'stop' | 'restart'
  ): Promise<ActionResult> {
    pending.value = { ...pending.value, [id]: true }
    try {
      const result =
        action === 'start'
          ? await desktop.services.start(id)
          : action === 'stop'
            ? await desktop.services.stop(id)
            : await desktop.services.restart(id)

      if (!result.ok) {
        message.warning(result.message ?? '操作未完成', 5)
      } else {
        message.success(result.message ?? '操作完成', 2.5)
      }
      await fetchAll()
      return result
    } catch (cause) {
      const messageText = (cause as Error).message
      message.error(messageText)
      return { ok: false, message: messageText }
    } finally {
      pending.value = { ...pending.value, [id]: false }
    }
  }

  async function runAll(action: 'start' | 'stop'): Promise<ActionResult> {
    loading.value = true
    try {
      const result =
        action === 'start'
          ? await desktop.services.startAll()
          : await desktop.services.stopAll()
      if (!result.ok) {
        message.warning(result.message ?? '部分服务未完成', 6)
      } else {
        message.success(result.message ?? '全部完成')
      }
      await fetchAll()
      return result
    } finally {
      loading.value = false
    }
  }

  return {
    statuses,
    loading,
    error,
    loaded,
    startupBypassed,
    pending,
    enabled,
    overall,
    runningCount,
    problemCount,
    byId,
    startupRequired,
    startupReady,
    startupFailed,
    startupWarnings,
    startupProgress,
    fetchAll,
    subscribe,
    dispose,
    run,
    runAll,
    bypassStartup,
  }
})
