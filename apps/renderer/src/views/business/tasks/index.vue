<script setup lang="ts">
import { ref } from 'vue'
import { ReloadOutlined } from '@ant-design/icons-vue'

/** 业务示意页 1：列表。演示 page-header + surface + a-table 的组合方式。 */
interface Row {
  id: string
  name: string
  status: 'running' | 'done' | 'failed'
  owner: string
  updated: string
}

const columns = [
  { title: '编号', dataIndex: 'id', key: 'id', width: 100 },
  { title: '任务', dataIndex: 'name', key: 'name', width: 280 },
  { title: '状态', dataIndex: 'status', key: 'status', width: 110 },
  { title: '负责人', dataIndex: 'owner', key: 'owner', width: 100 },
  { title: '更新时间', dataIndex: 'updated', key: 'updated', width: 170 },
]

const rows = ref<Row[]>([
  { id: 'T-1001', name: '示例任务 · 数据导入', status: 'running', owner: 'local', updated: '2026-12-14 15:20' },
  { id: 'T-1002', name: '示例任务 · 图层发布', status: 'done', owner: 'local', updated: '2026-12-14 14:02' },
  { id: 'T-1003', name: '示例任务 · 结果导出', status: 'failed', owner: 'local', updated: '2026-12-14 11:47' },
  { id: 'T-1004', name: '示例任务 · 巡检对比', status: 'done', owner: 'local', updated: '2026-12-13 18:30' },
])

const statusMeta: Record<Row['status'], { text: string; color: string }> = {
  running: { text: '进行中', color: 'processing' },
  done: { text: '已完成', color: 'success' },
  failed: { text: '失败', color: 'error' },
}

const loading = ref(false)
async function refresh(): Promise<void> {
  loading.value = true
  // 占位：真实项目替换为接口调用
  await new Promise((resolve) => setTimeout(resolve, 400))
  loading.value = false
}
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>任务列表</h1>
        <p>业务示意页之一：表格 + 分页 + 操作区。真实项目直接替换列与数据源。</p>
      </div>
      <div class="actions">
        <a-button size="small" :loading="loading" @click="refresh">
          <template #icon><ReloadOutlined /></template>
          刷新
        </a-button>
      </div>
    </header>

    <section class="surface">
      <a-table
        :columns="columns"
        :data-source="rows"
        row-key="id"
        size="middle"
        :pagination="{ pageSize: 10, hideOnSinglePage: true }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <a-tag :color="statusMeta[(record as Row).status].color">
              {{ statusMeta[(record as Row).status].text }}
            </a-tag>
          </template>
          <template v-else-if="column.key === 'id'">
            <span class="mono dim">{{ (record as Row).id }}</span>
          </template>
        </template>
      </a-table>
    </section>
  </div>
</template>

<style scoped lang="scss">
.surface {
  overflow: hidden;
  border-radius: var(--radius-lg);
}

</style>
