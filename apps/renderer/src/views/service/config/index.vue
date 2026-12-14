<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { FolderOpenOutlined, SaveOutlined, ReloadOutlined } from '@ant-design/icons-vue'
import type { ConfigSnapshot, ServiceId, ServicesConfig } from '@gis/shared'
import { desktop } from '@/api/desktop'
import { MODE_LABEL } from '@/utils/format'

const snapshot = ref<ConfigSnapshot | null>(null)
const draft = ref<ServicesConfig | null>(null)
const argsText = reactive<Record<string, string>>({})
const saving = ref(false)
const loading = ref(false)
const dirty = ref(false)
const issues = ref<string[]>([])

const serviceIds = computed<ServiceId[]>(() =>
  draft.value ? (Object.keys(draft.value.services) as ServiceId[]) : []
)

const serviceNames: Record<ServiceId, string> = {
  ruoyi: 'RuoYi 业务服务',
  geoserver: 'GeoServer',
}

const healthKinds: Record<ServiceId, string> = {
  ruoyi: 'HTTP 健康检查',
  geoserver: 'HTTP 健康检查',
}

const modeOptions = [
  { label: '本应用托管', value: 'managed' },
  { label: '外部接管', value: 'external' },
  { label: '禁用', value: 'disabled' },
]

/** 占位符说明用变量承载，避免模板里的花括号被 Vue 当成插值 */
const placeholderHint = '支持 {{port}} / {{host}} / {{dataDir}} 占位符，启动时替换为运行时值。'

async function load(): Promise<void> {
  loading.value = true
  try {
    const data = await desktop.config.get()
    snapshot.value = data
    draft.value = JSON.parse(JSON.stringify(data.services)) as ServicesConfig
    for (const id of Object.keys(draft.value.services) as ServiceId[]) {
      argsText[id] = (draft.value.services[id].args ?? []).join('\n')
    }
    dirty.value = false
    issues.value = []
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

function collect(): ServicesConfig {
  const next = JSON.parse(JSON.stringify(draft.value)) as ServicesConfig
  for (const id of Object.keys(next.services) as ServiceId[]) {
    const raw = argsText[id] ?? ''
    next.services[id].args = raw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
  }
  return next
}

async function save(): Promise<void> {
  if (!draft.value) return
  saving.value = true
  issues.value = []
  try {
    const result = await desktop.config.saveServices(collect())
    if (result.ok && result.data) {
      snapshot.value = result.data
      draft.value = JSON.parse(JSON.stringify(result.data.services)) as ServicesConfig
      dirty.value = false
      message.success('配置已保存，未运行的服务已按新配置生效')
    } else {
      issues.value = (result.message ?? '保存失败').split('；')
      message.error('配置校验未通过，请按提示修正')
    }
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    saving.value = false
  }
}

function isJar(value: string | undefined): boolean {
  return Boolean(value && value.toLowerCase().endsWith('.jar'))
}

onMounted(load)
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>配置</h1>
        <p>端口、路径与启动参数集中维护，保存后由主进程二次校验并写入配置文件。</p>
      </div>
      <div class="actions">
        <a-button shape="round" :loading="loading" @click="load"><ReloadOutlined />重新读取</a-button>
        <a-button type="primary" shape="round" :loading="saving" :disabled="!dirty" @click="save">
          <SaveOutlined />保存配置
        </a-button>
      </div>
    </div>

    <a-alert
      v-if="issues.length > 0"
      class="notice"
      type="error"
      show-icon
      :message="'以下配置项未通过校验'"
    >
      <template #description>
        <ul class="issue-list">
          <li v-for="(issue, index) in issues" :key="index">{{ issue }}</li>
        </ul>
      </template>
    </a-alert>

    <div class="surface panel paths">
      <div class="section-title"><h2>数据与配置路径</h2></div>
      <div class="path-list">
        <div class="path-row">
          <span class="label">用户数据目录</span>
          <span class="mono value">{{ snapshot?.dataDir ?? '—' }}</span>
        </div>
        <div class="path-row">
          <span class="label">服务配置</span>
          <span class="mono value">{{ snapshot?.servicesConfigPath ?? '—' }}</span>
        </div>
        <div class="path-row">
          <span class="label">应用配置</span>
          <span class="mono value">{{ snapshot?.configPath ?? '—' }}</span>
        </div>
      </div>
      <div class="actions">
        <a-button shape="round" @click="desktop.app.revealPath('data')"><FolderOpenOutlined />打开数据目录</a-button>
        <a-button shape="round" @click="desktop.app.revealPath('config')"><FolderOpenOutlined />打开配置目录</a-button>
      </div>
    </div>

    <div v-if="draft" class="service-list">
      <section v-for="id in serviceIds" :key="id" class="surface panel service-card">
        <div class="card-head">
          <div>
            <h2>{{ serviceNames[id] }}</h2>
            <span class="dim small">健康检查：{{ healthKinds[id] }}</span>
          </div>
          <a-select
            v-model:value="draft.services[id].mode"
            :options="modeOptions"
            style="width: 150px"
            @change="dirty = true"
          />
        </div>

        <div class="field-grid">
          <label class="field">
            <span>主机</span>
            <a-input v-model:value="draft.services[id].host" @change="dirty = true" />
          </label>

          <label class="field">
            <span>端口</span>
            <a-input-number
              v-model:value="draft.services[id].port"
              :min="1024"
              :max="65535"
              :controls="false"
              style="width: 100%"
              @change="dirty = true"
            />
          </label>

          <label class="field">
            <span>健康检查路径</span>
            <a-input
              v-model:value="draft.services[id].healthPath"
              :placeholder="id === 'geoserver' ? '/geoserver/web/' : '/captchaImage'"
              @change="dirty = true"
            />
          </label>

          <label v-if="draft.services[id].mode === 'managed'" class="field wide">
            <span>可执行文件（绝对路径，或 .jar）</span>
            <a-input
              v-model:value="draft.services[id].executable"
              placeholder="C:\path\to\service.exe"
              @change="dirty = true"
            />
          </label>

          <label v-if="isJar(draft.services[id].executable)" class="field wide">
            <span>Java 可执行文件（私有 JRE，不依赖系统 JAVA_HOME）</span>
            <a-input
              v-model:value="draft.services[id].javaPath"
              placeholder="resources\runtimes\java8\bin\java.exe"
              @change="dirty = true"
            />
          </label>

          <label v-if="draft.services[id].mode === 'managed'" class="field wide">
            <span>启动参数（每行一个，按数组传参，不会拼接 shell）</span>
            <a-textarea
              v-model:value="argsText[id]"
              :rows="3"
              placeholder="--server.port=18080"
              @change="dirty = true"
            />
          </label>
        </div>

        <p class="card-hint dim">
          当前模式：{{ MODE_LABEL[draft.services[id].mode] ?? draft.services[id].mode }}。{{ placeholderHint }}
        </p>
      </section>
    </div>

    <div class="surface panel">
      <div class="section-title">
        <h2>数据库</h2>
        <span class="sub">RuoYi 使用用户数据目录下的 SQLite 单文件数据库，无需单独配置凭据</span>
      </div>
      <div class="path-list">
        <div class="path-row">
          <span class="label">库文件</span>
          <span class="mono value">{{ snapshot?.dataDir ? `${snapshot.dataDir}\\data\\ruoyi\\gis.db` : '—' }}</span>
        </div>
      </div>
      <p class="hint dim">
        首次启动由业务后端自动建表并导入基线数据；后续升级按内部版本号增量迁移，库文件可直接备份复制。
      </p>
    </div>
  </div>
</template>

<style scoped lang="scss">
.notice {
  margin-bottom: var(--space-4);
}

.issue-list {
  margin: 4px 0 0;
  padding-left: 18px;
  font-size: 12px;
}

.panel {
  padding: var(--space-4) var(--space-5) var(--space-5);
  margin-bottom: var(--space-4);
}

.paths .path-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: var(--space-4);
}

.paths .path-row {
  display: flex;
  align-items: baseline;
  gap: var(--space-4);
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--surface-secondary);
  border: 1px solid var(--border-soft);
}

.paths .path-row .label {
  flex: 0 0 96px;
  margin: 0;
  font-size: 11.5px;
  letter-spacing: 0;
}

.paths .path-row .value {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  word-break: break-all;
}

.label {
  display: block;
  font-size: 11px;
  color: var(--text-muted);
  letter-spacing: 0.4px;
  margin-bottom: 2px;
}

.value {
  display: block;
  font-size: 12px;
  overflow-wrap: anywhere;
  line-height: 1.6;
}

.service-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

.service-card {
  margin-bottom: 0;
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  margin-bottom: var(--space-4);

  h2 {
    margin: 0 0 2px;
    font-size: 15px;
    font-weight: 620;
  }
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--space-3) var(--space-4);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;

  > span {
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  &.wide {
    grid-column: 1 / -1;
  }
}

.card-hint {
  margin: var(--space-3) 0 0;
  font-size: 11.5px;
}

.secret-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.secret-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.secret-name {
  display: flex;
  flex-direction: column;
  width: 160px;

  strong {
    font-size: 13px;
    font-weight: 600;
  }
}

.hint {
  margin: var(--space-3) 0 0;
  font-size: 11.5px;
  line-height: 1.7;
  max-width: 860px;
}

.small {
  font-size: 11.5px;
}
</style>
