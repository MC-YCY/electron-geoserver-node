<script setup lang="ts">
import { reactive } from 'vue'
import { message } from 'ant-design-vue'

/** 业务示意页 3：表单。演示 a-form 的排版、校验与提交反馈。 */
const form = reactive({
  name: '',
  type: 'import',
  enabled: true,
  remark: '',
})

const typeOptions = [
  { value: 'import', label: '数据导入' },
  { value: 'publish', label: '图层发布' },
  { value: 'export', label: '结果导出' },
]

function submit(): void {
  if (!form.name.trim()) {
    message.warning('请填写名称')
    return
  }
  // 占位：真实项目替换为接口调用
  message.success(`已提交：${form.name}（${typeOptions.find((o) => o.value === form.type)?.label}）`)
}

function reset(): void {
  form.name = ''
  form.type = 'import'
  form.enabled = true
  form.remark = ''
}
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>表单示例</h1>
        <p>业务示意页之三：表单排版与提交反馈。校验、错误提示按需接入 zod / 后端返回。</p>
      </div>
    </header>

    <section class="surface panel form-panel">
      <a-form layout="vertical" :model="form">
        <a-form-item label="名称" required>
          <a-input v-model:value="form.name" placeholder="例如：12 月巡检数据" allow-clear />
        </a-form-item>

        <a-form-item label="类型">
          <a-select v-model:value="form.type" :options="typeOptions" />
        </a-form-item>

        <a-form-item label="启用">
          <a-switch v-model:checked="form.enabled" />
        </a-form-item>

        <a-form-item label="备注">
          <a-textarea v-model:value="form.remark" :rows="3" placeholder="可留空" />
        </a-form-item>

        <a-form-item>
          <div class="form-actions">
            <a-button type="primary" @click="submit">提交</a-button>
            <a-button @click="reset">重置</a-button>
          </div>
        </a-form-item>
      </a-form>
    </section>
  </div>
</template>

<style scoped lang="scss">
.form-panel {
  max-width: 560px;
}

.form-actions {
  display: flex;
  gap: var(--space-2);
}
</style>
