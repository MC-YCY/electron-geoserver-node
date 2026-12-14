<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { ArrowLeftOutlined, EditOutlined, ShareAltOutlined } from '@ant-design/icons-vue'
import { PROJECTS, type ProjectRow } from './data'

const route = useRoute()
const router = useRouter()

const project = computed<ProjectRow | undefined>(() =>
  PROJECTS.find((row) => row.id === String(route.params.id))
)

const STATUS_META: Record<ProjectRow['status'], { label: string; color: string }> = {
  active: { label: '进行中', color: 'green' },
  review: { label: '待审核', color: 'gold' },
  archived: { label: '已归档', color: 'default' },
}

const meta = computed(() => (project.value ? STATUS_META[project.value.status] : null))

const milestones = computed(() => {
  const base = project.value?.layers ?? 0
  return [
    { label: '需求确认', done: true, hint: '业务范围与坐标系已锁定' },
    { label: '数据入库', done: base > 0, hint: `已归集 ${base} 个图层` },
    { label: '质量校验', done: base > 20, hint: '拓扑与属性完整性检查' },
    { label: '成果发布', done: project.value?.status === 'archived', hint: '发布到生产环境' },
  ]
})

function notImplemented(): void {
  message.info('业务占位：接入主程序后生效')
}
</script>

<template>
  <div class="page">
    <div class="page-narrow">
      <div class="detail-head">
        <a-button shape="circle" class="back" @click="router.back()">
          <ArrowLeftOutlined />
        </a-button>
        <div class="title-block">
          <h1>{{ project?.name ?? '项目详情' }}</h1>
          <div class="meta-row">
            <span class="mono dim">{{ project?.id ?? '—' }}</span>
            <a-tag v-if="meta" :color="meta.color">{{ meta.label }}</a-tag>
            <span class="dim small" v-if="project">负责人 {{ project.owner }}</span>
          </div>
        </div>
        <div class="actions">
          <a-button shape="round" @click="notImplemented"><ShareAltOutlined />分享</a-button>
          <a-button type="primary" shape="round" @click="notImplemented"><EditOutlined />编辑</a-button>
        </div>
      </div>

      <template v-if="project">
        <a-row :gutter="[16, 16]">
          <a-col :xs="24" :lg="15">
            <a-card :bordered="false" class="panel-card">
              <div class="section-title"><h2>基本信息</h2></div>
              <a-descriptions :column="{ xs: 1, sm: 2 }" bordered size="small">
                <a-descriptions-item label="项目编号">
                  <span class="mono">{{ project.id }}</span>
                </a-descriptions-item>
                <a-descriptions-item label="负责人">{{ project.owner }}</a-descriptions-item>
                <a-descriptions-item label="图层数">
                  <span class="mono">{{ project.layers }}</span>
                </a-descriptions-item>
                <a-descriptions-item label="状态">{{ meta?.label }}</a-descriptions-item>
                <a-descriptions-item label="更新时间" :span="2">
                  <span class="mono">{{ project.updatedAt }}</span>
                </a-descriptions-item>
              </a-descriptions>

              <div class="section-title spaced"><h2>进展</h2></div>
              <ul class="milestones">
                <li v-for="item in milestones" :key="item.label" :class="{ done: item.done }">
                  <span class="dot" />
                  <div>
                    <strong>{{ item.label }}</strong>
                    <span class="dim small">{{ item.hint }}</span>
                  </div>
                </li>
              </ul>
            </a-card>
          </a-col>

          <a-col :xs="24" :lg="9">
            <a-card :bordered="false" class="panel-card">
              <div class="section-title"><h2>摘要</h2></div>
              <p class="muted">
                该项目属于业务主程序示例数据。接入主程序后，此处展示项目描述、责任团队与关联图层目录。
              </p>
              <div class="stat-grid">
                <div class="stat">
                  <span class="num mono">{{ project.layers }}</span>
                  <span class="label">图层</span>
                </div>
                <div class="stat">
                  <span class="num mono">{{ project.status === 'active' ? '进行中' : project.status === 'review' ? '待审核' : '已归档' }}</span>
                  <span class="label">当前阶段</span>
                </div>
              </div>
              <a-button block shape="round" @click="router.push('/business/layers')">
                查看图层资源
              </a-button>
            </a-card>
          </a-col>
        </a-row>
      </template>

      <a-empty v-else description="未找到该项目" class="missing">
        <a-button type="primary" shape="round" @click="router.push('/business/projects')">
          返回项目列表
        </a-button>
      </a-empty>
    </div>
  </div>
</template>

<style scoped lang="scss">
.detail-head {
  display: flex;
  align-items: flex-start;
  gap: var(--space-4);
  margin-bottom: var(--space-5);
}

.back {
  margin-top: 2px;
}

.title-block {
  flex: 1;
  min-width: 0;

  h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 650;
    letter-spacing: -0.3px;
  }
}

.meta-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: 6px;
  font-size: 12px;
}

.panel-card {
  background: var(--surface-primary);
  border-radius: var(--radius-lg);
}

.spaced {
  margin-top: var(--space-5);
}

.milestones {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;

  li {
    display: flex;
    gap: 12px;
    align-items: flex-start;

    .dot {
      width: 10px;
      height: 10px;
      margin-top: 4px;
      border-radius: 50%;
      border: 2px solid var(--border-strong);
    }

    &.done .dot {
      border-color: var(--brand-primary);
      background: var(--brand-primary);
    }

    div {
      display: flex;
      flex-direction: column;
    }

    strong {
      font-size: 13px;
      font-weight: 600;
    }
  }
}

.stat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
  margin: var(--space-4) 0;
}

.stat {
  display: flex;
  flex-direction: column;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: var(--surface-secondary);

  .num {
    font-size: 20px;
    font-weight: 650;
    color: var(--brand-strong);
  }

  .label {
    font-size: 11.5px;
    color: var(--text-muted);
  }
}

.missing {
  margin-top: var(--space-8);
}
</style>
