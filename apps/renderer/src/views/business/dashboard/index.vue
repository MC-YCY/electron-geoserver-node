<script setup lang="ts">
/** 业务示意页 2：指标。演示 hero + 指标卡 + 进度条的用法与配色。 */
const stats = [
  { label: '今日处理', value: '1,284', unit: '条', trend: '+12.4%' },
  { label: '平均耗时', value: '86', unit: 'ms', trend: '-8.1%' },
  { label: '失败率', value: '0.7', unit: '%', trend: '+0.2%' },
]

const tasks = [
  { name: '数据导入', percent: 100, tone: 'success' },
  { name: '图层发布', percent: 72, tone: 'active' },
  { name: '结果导出', percent: 38, tone: 'active' },
  { name: '巡检对比', percent: 5, tone: 'normal' },
]
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>数据看板</h1>
        <p>业务示意页之二：指标卡与进度。图表能力按需引入（模板不预装 echarts）。</p>
      </div>
    </header>

    <section class="hero">
      <div class="hero-main">
        <span class="hero-label">运行概览</span>
        <strong class="hero-value">稳定</strong>
        <span class="hero-sub">最近 24 小时无异常退出</span>
      </div>
    </section>

    <div class="stats">
      <section v-for="item in stats" :key="item.label" class="surface panel stat">
        <span class="muted small">{{ item.label }}</span>
        <div class="stat-value">
          {{ item.value }}<small>{{ item.unit }}</small>
        </div>
        <span class="stat-trend">{{ item.trend }}</span>
      </section>
    </div>

    <section class="surface panel">
      <div class="section-title">
        <h2>任务进度</h2>
        <span class="sub">示意数据</span>
      </div>
      <div v-for="task in tasks" :key="task.name" class="bar-row">
        <span class="bar-name">{{ task.name }}</span>
        <a-progress :percent="task.percent" :status="task.tone as never" size="small" />
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--space-4);
  margin: var(--space-4) 0;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stat-value {
  font-size: 26px;
  font-weight: 640;
  line-height: 1.1;

  small {
    margin-left: 4px;
    font-size: 12px;
    font-weight: 400;
    color: var(--text-muted);
  }
}

.stat-trend {
  font-size: 12px;
  color: var(--brand-strong);
}

.hero-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hero-label {
  font-size: 12px;
  opacity: 0.7;
}

.hero-value {
  font-size: 28px;
  font-weight: 680;
}

.hero-sub {
  font-size: 12px;
  opacity: 0.75;
}

.bar-row {
  display: grid;
  grid-template-columns: 110px 1fr;
  align-items: center;
  gap: var(--space-3);
  padding: 6px 0;
}

.bar-name {
  font-size: 13px;
  color: var(--text-secondary);
}
</style>
