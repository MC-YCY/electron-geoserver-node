<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { PlusOutlined, ImportOutlined } from '@ant-design/icons-vue'
import { PROJECTS, type ProjectRow } from './data'

const router = useRouter()
const keyword = ref('')
const status = ref<string | number>('all')

const statusOptions = [
  { label: '全部', value: 'all' },
  { label: '进行中', value: 'active' },
  { label: '待审核', value: 'review' },
  { label: '已归档', value: 'archived' },
]

const STATUS_META: Record<ProjectRow['status'], { label: string; color: string }> = {
  active: { label: '进行中', color: 'green' },
  review: { label: '待审核', color: 'gold' },
  archived: { label: '已归档', color: 'default' },
}

const columns = [
  { title: '项目', dataIndex: 'name', key: 'name', ellipsis: true },
  { title: '负责人', dataIndex: 'owner', key: 'owner', width: 110 },
  { title: '图层数', dataIndex: 'layers', key: 'layers', width: 96 },
  { title: '状态', dataIndex: 'status', key: 'status', width: 110 },
  { title: '更新时间', dataIndex: 'updatedAt', key: 'updatedAt', width: 168 },
  { title: '操作', key: 'action', width: 96 },
]

const rows = computed(() =>
  PROJECTS.filter((row) => {
    const matchStatus = status.value === 'all' || row.status === status.value
    const matchKeyword =
      keyword.value.trim().length === 0 ||
      row.name.includes(keyword.value.trim()) ||
      row.owner.includes(keyword.value.trim())
    return matchStatus && matchKeyword
  })
)

function openProject(row: ProjectRow): void {
  void router.push(`/business/projects/${row.id}`)
}

function notImplemented(): void {
  message.info('业务占位：接入主程序后生效')
}
</script>

<template>
  <div class="page">
    <div class="page-narrow">
      <div class="page-header">
        <div>
          <h1>项目管理</h1>
          <p>业务程序的模块之一。点击任意项目进入详情，演示「模块 → 详情」的层级导航。</p>
        </div>
        <div class="actions">
          <a-button shape="round" @click="notImplemented">
            <ImportOutlined />导入项目
          </a-button>
          <a-button type="primary" shape="round" @click="notImplemented">
            <PlusOutlined />新建项目
          </a-button>
        </div>
      </div>

      <div class="surface toolbar">
        <a-input
          v-model:value="keyword"
          placeholder="按项目名称或负责人筛选"
          allow-clear
          style="width: 260px"
        />
        <a-segmented v-model:value="status" :options="statusOptions" />
        <span class="grow" />
        <span class="dim small">共 {{ rows.length }} 个项目</span>
      </div>

      <div class="surface table-wrap">
        <a-table
          :data-source="rows"
          :columns="columns"
          :pagination="false"
          :scroll="{ x: 760 }"
          row-key="id"
          size="middle"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'name'">
              <button class="name-cell" type="button" @click="openProject(record as ProjectRow)">
                <span class="name">{{ record.name }}</span>
                <span class="id mono">{{ record.id }}</span>
              </button>
            </template>
            <template v-else-if="column.key === 'layers'">
              <span class="mono">{{ record.layers }}</span>
            </template>
            <template v-else-if="column.key === 'status'">
              <a-tag :color="STATUS_META[record.status as ProjectRow['status']].color">
                {{ STATUS_META[record.status as ProjectRow['status']].label }}
              </a-tag>
            </template>
            <template v-else-if="column.key === 'updatedAt'">
              <span class="mono small dim">{{ record.updatedAt }}</span>
            </template>
            <template v-else-if="column.key === 'action'">
              <a-button type="link" size="small" @click="openProject(record as ProjectRow)">
                打开
              </a-button>
            </template>
          </template>
          <template #emptyText>
            <a-empty description="没有符合条件的项目" />
          </template>
        </a-table>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  margin-bottom: var(--space-4);
  flex-wrap: wrap;
}

.table-wrap {
  overflow-x: auto;
  padding: var(--space-2) var(--space-2) 0;
}

.name-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font-family: inherit;

  .name {
    font-weight: 600;
    color: var(--text-primary);
    transition: color 0.15s ease;
  }

  &:hover .name {
    color: var(--brand-strong);
  }

  .id {
    font-size: 11px;
    color: var(--text-muted);
  }
}

.small {
  font-size: 11.5px;
}
</style>
