<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { CompressOutlined, PoweroffOutlined, RightOutlined } from '@ant-design/icons-vue'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'
import { desktop, desktopAvailable } from '@/api/desktop'

const visible = ref(false)
let off: (() => void) | null = null

onMounted(() => {
  if (!desktopAvailable) return
  off = desktop.app.onCloseRequested(() => {
    visible.value = true
  })
})

onUnmounted(() => off?.())

function cancel(): void {
  visible.value = false
}

async function choose(action: 'tray' | 'quit'): Promise<void> {
  visible.value = false
  try {
    await desktop.app.closeAction(action)
  } catch {
    // 退出动作可能直接结束进程，IPC Promise 中断属于预期
  }
}
</script>

<template>
  <a-modal
    :open="visible"
    :footer="null"
    :width="460"
    :centered="true"
    :mask-closable="false"
    wrap-class-name="close-confirm-modal"
    @cancel="cancel"
  >
    <div class="close-confirm">
      <header class="head">
        <span class="head-icon" aria-hidden="true">
          <BrandMark :size="24" />
        </span>
        <div class="head-text">
          <h3>关闭 SA Box</h3>
          <p>选择关闭方式，本地服务会按选择继续或停止。</p>
        </div>
      </header>

      <div class="options">
        <a-button class="option-card" block @click="choose('tray')">
          <span class="option-icon tray"><CompressOutlined /></span>
          <span class="option-main">
            <strong>最小化到托盘</strong>
            <small>窗口隐藏，MySQL、Redis、RuoYi、GeoServer 继续运行</small>
          </span>
          <RightOutlined class="chevron" />
        </a-button>

        <a-button class="option-card danger" block @click="choose('quit')">
          <span class="option-icon quit"><PoweroffOutlined /></span>
          <span class="option-main">
            <strong>退出应用</strong>
            <small>立即停止全部服务并退出程序</small>
          </span>
          <RightOutlined class="chevron" />
        </a-button>
      </div>

      <footer class="foot">
        <a-button type="text" @click="cancel">取消</a-button>
      </footer>
    </div>
  </a-modal>
</template>

<style scoped lang="scss">
.close-confirm {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding-right: 22px;
}

.head-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  border-radius: 14px;
  background: var(--brand-soft);
}

.head-text {
  min-width: 0;

  h3 {
    margin: 0;
    font-size: 18px;
    font-weight: 650;
    letter-spacing: -0.2px;
    color: var(--text-primary);
  }

  p {
    margin: 5px 0 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-secondary);
    white-space: nowrap;
  }
}

.options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.option-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: auto;
  padding: 12px 14px;
  text-align: left;
  white-space: normal;
  border-radius: 12px;
  border: 1px solid var(--border-soft);
  background: var(--surface-secondary);
  transition: border-color 0.15s ease, background 0.15s ease;

  &:hover {
    border-color: color-mix(in srgb, var(--brand-primary) 45%, var(--border-soft));
    background: color-mix(in srgb, var(--brand-primary) 4%, var(--surface-secondary));
  }
}

.option-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border-radius: 10px;
  font-size: 16px;

  &.tray {
    color: var(--status-success);
    background: color-mix(in srgb, var(--status-success) 12%, transparent);
  }

  &.quit {
    color: var(--status-danger);
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
  }
}

.option-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;

  strong {
    font-size: 13.5px;
    font-weight: 620;
    color: var(--text-primary);
  }

  small {
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text-muted);
  }
}

.option-card.danger .option-main strong {
  color: var(--status-danger);
}

.chevron {
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--text-muted);
}

.foot {
  display: flex;
  justify-content: flex-end;
}

:global(.close-confirm-modal .ant-modal-content) {
  padding: 24px;
  border-radius: 20px;
}
</style>
