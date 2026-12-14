<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { ArrowLeftOutlined, DownloadOutlined, EyeOutlined } from '@ant-design/icons-vue'
import LayerPreview from '@/styles/icon-svg/LayerPreview.vue'
import { ASSETS, type AssetCard } from './data'

const route = useRoute()
const router = useRouter()

const asset = computed<AssetCard | undefined>(() =>
  ASSETS.find((item) => item.id === String(route.params.id))
)

const kindColor: Record<AssetCard['kind'], string> = {
  矢量: 'green',
  栅格: 'gold',
  三维: 'purple',
}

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
          <h1>{{ asset?.name ?? '图层详情' }}</h1>
          <div class="meta-row">
            <span class="mono dim">{{ asset?.id ?? '—' }}</span>
            <a-tag v-if="asset" :color="kindColor[asset.kind]">{{ asset.kind }}</a-tag>
          </div>
        </div>
        <div class="actions">
          <a-button shape="round" @click="notImplemented"><DownloadOutlined />导出</a-button>
          <a-button type="primary" shape="round" @click="notImplemented"><EyeOutlined />预览</a-button>
        </div>
      </div>

      <template v-if="asset">
        <a-row :gutter="[16, 16]">
          <a-col :xs="24" :lg="15">
            <a-card :bordered="false" class="panel-card preview-card">
              <div class="preview-head">
                <span>图层预览</span>
                <span class="mono dim small">{{ asset.crs }}</span>
              </div>
              <div class="preview-canvas">
                <LayerPreview />
                <span class="preview-hint">地图引擎接入后在此渲染真实图层</span>
              </div>
            </a-card>
          </a-col>

          <a-col :xs="24" :lg="9">
            <a-card :bordered="false" class="panel-card">
              <div class="section-title"><h2>图层元数据</h2></div>
              <a-descriptions :column="1" bordered size="small">
                <a-descriptions-item label="标识">
                  <span class="mono">{{ asset.id }}</span>
                </a-descriptions-item>
                <a-descriptions-item label="类型">{{ asset.kind }}</a-descriptions-item>
                <a-descriptions-item label="规模">{{ asset.features }}</a-descriptions-item>
                <a-descriptions-item label="坐标系">
                  <span class="mono">{{ asset.crs }}</span>
                </a-descriptions-item>
                <a-descriptions-item label="更新时间">
                  <span class="mono">{{ asset.updatedAt }}</span>
                </a-descriptions-item>
              </a-descriptions>
            </a-card>
          </a-col>
        </a-row>
      </template>

      <a-empty v-else description="未找到该图层资源" class="missing">
        <a-button type="primary" shape="round" @click="router.push('/business/layers')">
          返回图层列表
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
}

.panel-card {
  background: var(--surface-primary);
  border-radius: var(--radius-lg);
}

.preview-card {
  padding-bottom: var(--space-4);
}

.preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-3);
  font-size: 12.5px;
  color: var(--text-secondary);
}

.preview-canvas {
  position: relative;
  border-radius: var(--radius-md);
  overflow: hidden;
  aspect-ratio: 2 / 1;

  svg {
    width: 100%;
    height: 100%;
    display: block;
  }
}

.preview-hint {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  font-size: 11.5px;
  color: var(--text-muted);
  background: var(--surface-primary);
  padding: 2px 10px;
  border-radius: 999px;
}

.missing {
  margin-top: var(--space-8);
}
</style>
