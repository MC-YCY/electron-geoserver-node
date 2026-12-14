<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { CloudUploadOutlined, PlusOutlined } from '@ant-design/icons-vue'
import { ASSETS, type AssetCard } from './data'

const router = useRouter()
const keyword = ref('')
const kind = ref<string | number>('all')

const counts = computed(() => ({
  all: ASSETS.length,
  vector: ASSETS.filter((a) => a.kind === '矢量').length,
  raster: ASSETS.filter((a) => a.kind === '栅格').length,
  model: ASSETS.filter((a) => a.kind === '三维').length,
}))

const kindOptions = computed(() => [
  { label: `全部 ${counts.value.all}`, value: 'all' },
  { label: `矢量 ${counts.value.vector}`, value: '矢量' },
  { label: `栅格 ${counts.value.raster}`, value: '栅格' },
  { label: `三维 ${counts.value.model}`, value: '三维' },
])

const rows = computed(() =>
  ASSETS.filter((asset) => {
    const matchKind = kind.value === 'all' || asset.kind === kind.value
    const matchKeyword =
      keyword.value.trim().length === 0 || asset.name.includes(keyword.value.trim())
    return matchKind && matchKeyword
  })
)

const kindColor: Record<AssetCard['kind'], string> = {
  矢量: 'green',
  栅格: 'gold',
  三维: 'purple',
}

function notImplemented(): void {
  message.info('业务占位：接入主程序后生效')
}

function openLayer(asset: AssetCard): void {
  void router.push(`/business/layers/${asset.id}`)
}
</script>

<template>
  <div class="page">
    <div class="page-narrow">
      <div class="page-header">
        <div>
          <h1>图层资源</h1>
          <p>业务程序的模块之一。真实图层目录由主程序从 GeoServer / 业务库读取。</p>
        </div>
        <div class="actions">
          <a-button shape="round" @click="notImplemented"><CloudUploadOutlined />批量入库</a-button>
          <a-button type="primary" shape="round" @click="notImplemented"><PlusOutlined />上传资源</a-button>
        </div>
      </div>

      <div class="surface toolbar">
        <a-input
          v-model:value="keyword"
          placeholder="按图层名称筛选"
          allow-clear
          style="width: 240px"
        />
        <a-segmented v-model:value="kind" :options="kindOptions" />
      </div>

      <a-empty v-if="rows.length === 0" description="没有符合条件的图层资源" class="empty" />

      <div v-else class="asset-grid">
        <article
          v-for="asset in rows"
          :key="asset.id"
          class="surface asset-card"
          tabindex="0"
          @click="openLayer(asset)"
          @keydown.enter="openLayer(asset)"
        >
          <header>
            <a-tag :color="kindColor[asset.kind]">{{ asset.kind }}</a-tag>
            <span class="id mono">{{ asset.id }}</span>
          </header>
          <h3>{{ asset.name }}</h3>
          <dl>
            <div>
              <dt>规模</dt>
              <dd>{{ asset.features }}</dd>
            </div>
            <div>
              <dt>坐标系</dt>
              <dd class="mono">{{ asset.crs }}</dd>
            </div>
            <div>
              <dt>更新</dt>
              <dd class="mono">{{ asset.updatedAt }}</dd>
            </div>
          </dl>
          <footer>
            <a-button type="link" size="small" @click.stop="openLayer(asset)">查看详情</a-button>
            <a-button type="link" size="small" @click.stop="notImplemented">样式</a-button>
          </footer>
        </article>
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

.asset-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(268px, 1fr));
  gap: var(--space-3);
}

.asset-card {
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  cursor: pointer;
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;

  &:hover,
  &:focus-visible {
    transform: translateY(-2px);
    border-color: var(--brand-border);
    box-shadow: var(--shadow-raised);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h3 {
    margin: 0;
    font-size: 14.5px;
    font-weight: 620;
  }

  dl {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;

    div {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-2);
    }

    dt {
      font-size: 11.5px;
      color: var(--text-muted);
    }

    dd {
      margin: 0;
      font-size: 12px;
      color: var(--text-secondary);
    }
  }

  footer {
    display: flex;
    gap: 2px;
    margin-top: auto;
    padding-top: var(--space-2);
    border-top: 1px solid var(--border-soft);
  }
}

.id {
  font-size: 11px;
  color: var(--text-muted);
}

.empty {
  padding: var(--space-8) 0;
  background: var(--surface-primary);
  border-radius: var(--radius-lg);
}
</style>
