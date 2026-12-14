<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { ArrowRightOutlined, CompassOutlined } from '@ant-design/icons-vue'
import TrendIcon from '@/styles/icon-svg/TrendIcon.vue'
import type { EChartsOption } from 'echarts'
import EChart from '@/components/EChart.vue'
import { useThemeStore } from '@/stores/theme'
interface KpiItem {
  label: string
  value: string
  unit?: string
  delta: number
  hint: string
  /** 指标下降算好（如响应时间） */
  goodWhenDown?: boolean
}

const KPIS: KpiItem[] = [
  { label: '在线项目', value: '128', delta: 6.4, hint: '较上周新增 8 个' },
  { label: '图层资源', value: '342', delta: 2.1, hint: '其中矢量图层 219 个' },
  { label: '今日请求', value: '1.24', unit: '万', delta: 12.8, hint: '峰值 2 130 次/分' },
  { label: '平均响应', value: '86', unit: 'ms', delta: -4.2, hint: 'P95 210 ms', goodWhenDown: true },
]

interface SeriesPoint {
  label: string
  value: number
}

const ACCESS_TREND: SeriesPoint[] = [
  { label: '11-24', value: 6420 },
  { label: '11-25', value: 7180 },
  { label: '11-26', value: 6890 },
  { label: '11-27', value: 8240 },
  { label: '11-28', value: 9610 },
  { label: '11-29', value: 7320 },
  { label: '11-30', value: 5980 },
  { label: '12-01', value: 8760 },
  { label: '12-02', value: 9340 },
  { label: '12-03', value: 10240 },
  { label: '12-04', value: 9870 },
  { label: '12-05', value: 11120 },
  { label: '12-06', value: 8460 },
  { label: '12-07', value: 12480 },
]

const MODULE_LATENCY: SeriesPoint[] = [
  { label: '瓦片服务', value: 62 },
  { label: '要素查询', value: 88 },
  { label: '空间分析', value: 210 },
  { label: '工程接口', value: 74 },
  { label: '鉴权', value: 31 },
]

interface AssetMixItem {
  label: string
  value: number
}

const ASSET_MIX: AssetMixItem[] = [
  { label: '矢量图层', value: 219 },
  { label: '栅格影像', value: 68 },
  { label: '三维模型', value: 34 },
  { label: '其他资源', value: 21 },
]

interface TaskRow {
  id: string
  name: string
  module: string
  duration: string
  finishedAt: string
  result: 'success' | 'warning' | 'failed'
}

const RECENT_TASKS: TaskRow[] = [
  { id: 'T-8842', name: '全域瓦片重建', module: '瓦片服务', duration: '4 分 12 秒', finishedAt: '10:42', result: 'success' },
  { id: 'T-8841', name: '要素索引增量同步', module: '要素查询', duration: '38 秒', finishedAt: '10:26', result: 'success' },
  { id: 'T-8839', name: '缓冲区叠加分析', module: '空间分析', duration: '2 分 05 秒', finishedAt: '09:58', result: 'warning' },
  { id: 'T-8836', name: '外部影像入库', module: '资源管理', duration: '—', finishedAt: '09:31', result: 'failed' },
]

const theme = useThemeStore()

/** ECharts 画布无法直接使用 CSS var()，这里把春芽主题令牌转成具体颜色 */
const palette = computed(() => {
  void theme.isDark
  const styles = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string): string =>
    styles.getPropertyValue(name).trim() || fallback
  return {
    brand: read('--brand-primary', '#448a63'),
    text: read('--text-secondary', '#4b5f55'),
    muted: read('--text-muted', '#7a8d82'),
    border: read('--border-default', 'rgba(30, 48, 40, 0.09)'),
    surface: read('--surface-primary', '#fefefe'),
    series: [
      read('--series-1', '#448a63'),
      read('--series-2', '#c78fa0'),
      read('--series-3', '#c9a83f'),
      read('--series-4', '#8b83d6'),
      read('--series-5', '#6fa8a0'),
    ],
  }
})

function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '')
  if (value.length !== 6) return hex
  const r = Number.parseInt(value.slice(0, 2), 16)
  const g = Number.parseInt(value.slice(2, 4), 16)
  const b = Number.parseInt(value.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

const totalAssets = computed(() => ASSET_MIX.reduce((sum, item) => sum + item.value, 0))

const trendOption = computed<EChartsOption>(() => {
  const p = palette.value
  return {
    grid: { left: 8, right: 16, top: 20, bottom: 6, containLabel: true },
    tooltip: { trigger: 'axis' },
    xAxis: {
      type: 'category',
      data: ACCESS_TREND.map((point) => point.label),
      boundaryGap: false,
      axisLine: { lineStyle: { color: p.border } },
      axisTick: { show: false },
      axisLabel: { color: p.muted, fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: p.border, type: 'dashed' } },
      axisLabel: {
        color: p.muted,
        fontSize: 10,
        formatter: (value: number) =>
          value >= 10000 ? `${(value / 10000).toFixed(1)}万` : String(value),
      },
    },
    series: [
      {
        name: '访问量',
        type: 'line',
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 2, color: p.brand },
        itemStyle: { color: p.brand },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: withAlpha(p.brand, 0.22) },
              { offset: 1, color: withAlpha(p.brand, 0) },
            ],
          },
        },
        data: ACCESS_TREND.map((point) => point.value),
      },
    ],
  }
})

const mixOption = computed<EChartsOption>(() => {
  const p = palette.value
  return {
    color: p.series,
    tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    legend: {
      orient: 'vertical',
      right: 4,
      top: 'middle',
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 10,
      textStyle: { color: p.text, fontSize: 11 },
    },
    title: {
      text: String(totalAssets.value),
      subtext: '资源总数',
      left: '32%',
      top: '40%',
      textAlign: 'center',
      textStyle: { color: p.text, fontSize: 17, fontWeight: 600 },
      subtextStyle: { color: p.muted, fontSize: 10 },
    },
    series: [
      {
        name: '资源构成',
        type: 'pie',
        radius: ['50%', '72%'],
        center: ['32%', '50%'],
        label: { show: false },
        labelLine: { show: false },
        itemStyle: { borderColor: p.surface, borderWidth: 2 },
        data: ASSET_MIX.map((item) => ({ name: item.label, value: item.value })),
      },
    ],
  }
})

const latencyOption = computed<EChartsOption>(() => {
  const p = palette.value
  return {
    grid: { left: 8, right: 44, top: 6, bottom: 6, containLabel: true },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: p.border, type: 'dashed' } },
      axisLabel: { color: p.muted, fontSize: 10 },
    },
    yAxis: {
      type: 'category',
      data: MODULE_LATENCY.map((item) => item.label),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: p.text, fontSize: 11 },
    },
    series: [
      {
        name: '平均响应',
        type: 'bar',
        barWidth: 10,
        itemStyle: { color: p.brand, borderRadius: [0, 6, 6, 0] },
        label: { show: true, position: 'right', color: p.muted, fontSize: 10, formatter: '{c} ms' },
        data: MODULE_LATENCY.map((item) => item.value),
      },
    ],
  }
})

const router = useRouter()

function deltaTone(item: KpiItem): string {
  const good = item.goodWhenDown ? item.delta < 0 : item.delta > 0
  return good ? 'good' : 'bad'
}

const totalRequests = computed(() =>
  ACCESS_TREND.reduce((sum, point) => sum + point.value, 0).toLocaleString('zh-CN')
)

const taskColumns = [
  { title: '任务', dataIndex: 'name', key: 'name', ellipsis: true },
  { title: '模块', dataIndex: 'module', key: 'module', width: 100 },
  { title: '耗时', dataIndex: 'duration', key: 'duration', width: 100 },
  { title: '结果', dataIndex: 'result', key: 'result', width: 84 },
]

const resultMeta: Record<string, { label: string; color: string }> = {
  success: { label: '成功', color: 'green' },
  warning: { label: '告警', color: 'gold' },
  failed: { label: '失败', color: 'red' },
}

function notImplemented(): void {
  message.info('这是业务占位页面，接入主程序后生效')
}
</script>

<template>
  <div class="page">
    <div class="page-narrow">
      <section class="hero hero-main">
        <div class="hero-copy">
          <span class="eyebrow">业务程序 · 概览</span>
          <h1>让空间数据自然生长</h1>
          <p>聚合项目、图层与分析任务，一处掌握业务运行的全貌。示例数据用于验证页面结构与交互。</p>
          <div class="hero-actions">
            <a-button type="primary" shape="round" @click="router.push('/business/projects')">
              查看项目
              <ArrowRightOutlined />
            </a-button>
            <a-button shape="round" class="ghost" @click="notImplemented">刷新数据</a-button>
          </div>
        </div>
        <div class="hero-badge" aria-hidden="true">
          <CompassOutlined />
          <span>{{ totalRequests }}</span>
          <small>近 14 天请求</small>
        </div>
      </section>

      <a-row :gutter="[16, 16]" class="kpi-row">
        <a-col v-for="item in KPIS" :key="item.label" :xs="24" :sm="12" :xl="6">
          <div class="surface kpi">
            <span class="kpi-label">{{ item.label }}</span>
            <div class="kpi-value">
              <span class="num mono">{{ item.value }}</span>
              <span v-if="item.unit" class="unit">{{ item.unit }}</span>
              <span class="delta" :class="deltaTone(item)">
                <TrendIcon :up="item.delta >= 0" />
                {{ Math.abs(item.delta).toFixed(1) }}%
              </span>
            </div>
            <span class="kpi-hint">{{ item.hint }}</span>
          </div>
        </a-col>
      </a-row>

      <div class="grid-2">
        <a-card :bordered="false" class="panel-card">
          <div class="section-title">
            <h2>访问趋势</h2>
            <span class="sub">近 14 天 · 累计 {{ totalRequests }} 次</span>
          </div>
          <EChart :option="trendOption" :height="220" />
        </a-card>

        <a-card :bordered="false" class="panel-card">
          <div class="section-title">
            <h2>资源构成</h2>
            <span class="sub">按图层类型</span>
          </div>
          <EChart :option="mixOption" :height="220" />
        </a-card>
      </div>

      <div class="grid-2">
        <a-card :bordered="false" class="panel-card">
          <div class="section-title">
            <h2>模块平均响应</h2>
            <span class="sub">单位 ms</span>
          </div>
          <EChart :option="latencyOption" :height="200" />
          <p class="note">空间分析耗时明显高于其他模块，属于预期（涉及大量几何运算）。</p>
        </a-card>

        <a-card :bordered="false" class="panel-card">
          <div class="section-title">
            <h2>最近任务</h2>
            <a-button type="link" size="small" @click="router.push('/business/projects')">查看项目</a-button>
          </div>
          <a-table
            :data-source="RECENT_TASKS"
            :columns="taskColumns"
            :pagination="false"
            size="small"
            row-key="id"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'result'">
                <a-tag :color="resultMeta[record.result as string]?.color">
                  {{ resultMeta[record.result as string]?.label }}
                </a-tag>
              </template>
              <template v-else-if="column.key === 'duration'">
                <span class="mono">{{ record.duration }}</span>
              </template>
            </template>
          </a-table>
        </a-card>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.hero-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-6);
  margin-bottom: var(--space-5);
}

.hero-copy {
  position: relative;
  z-index: 1;
  max-width: 620px;
}

.eyebrow {
  display: inline-block;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.8px;
  color: rgba(15, 32, 24, 0.6);
  margin-bottom: 8px;
}

.hero h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 700;
  letter-spacing: -0.6px;
  color: #0f2018;
}

.hero p {
  margin: 10px 0 0;
  font-size: 13.5px;
  line-height: 1.7;
  color: rgba(15, 32, 24, 0.72);
}

.hero-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-5);

  .ghost {
    background: rgba(255, 255, 255, 0.42);
    border-color: rgba(255, 255, 255, 0.5);
    color: #0f2018;
  }
}

.hero-badge {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 132px;
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: rgba(255, 255, 255, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.5);
  color: #0f2018;

  .anticon {
    font-size: 20px;
    opacity: 0.7;
  }

  span {
    font-size: 22px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  small {
    font-size: 11px;
    opacity: 0.7;
  }
}

.kpi-row {
  margin-bottom: var(--space-4);
}

.kpi {
  padding: var(--space-4) var(--space-5);
  display: flex;
  flex-direction: column;
  gap: 4px;
  height: 100%;
}

.kpi-label {
  font-size: 11.5px;
  color: var(--text-muted);
  letter-spacing: 0.3px;
}

.kpi-value {
  display: flex;
  align-items: baseline;
  gap: 5px;

  .num {
    font-size: 23px;
    font-weight: 650;
    letter-spacing: -0.3px;
  }

  .unit {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .delta {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
    font-size: 11.5px;
    font-family: var(--font-mono);

    &.good {
      color: var(--status-success);
    }

    &.bad {
      color: var(--status-danger);
    }
  }
}

.kpi-hint {
  font-size: 11.5px;
  color: var(--text-secondary);
}

.grid-2 {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

@media (max-width: 1180px) {
  .grid-2 {
    grid-template-columns: minmax(0, 1fr);
  }

  .hero-main {
    flex-direction: column;
    align-items: flex-start;
  }
}

.panel-card {
  min-width: 0;
  background: var(--surface-primary);
  border-radius: var(--radius-lg);
}

.note {
  margin: var(--space-3) 0 0;
  font-size: 11.5px;
  color: var(--text-muted);
  line-height: 1.6;
}
</style>
