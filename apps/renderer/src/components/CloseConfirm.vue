<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { CompressOutlined, PoweroffOutlined, RightOutlined } from '@ant-design/icons-vue'
import BrandMark from '@/styles/icon-svg/BrandMark.vue'
import { desktopAvailable, getDesktop } from '@/api/desktop'

/**
 * 关闭确认（沿用旧版交互）：
 * 点右上角 × 不直接退出，先问「收进托盘继续跑」还是「退出并停止服务」。
 * 最小化按钮仍走系统任务栏，不需要确认。
 */
const visible = ref(false)
let off: (() => void) | null = null

onMounted(() => {
  if (!desktopAvailable) return
  off = getDesktop().app.onCloseRequested(() => {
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
    await getDesktop().app.closeAction(action)
  } catch {
    // 退出会直接结束进程，IPC Promise 中断属预期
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
            <small>窗口隐藏，服务端与 GIS 继续运行</small>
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
  border-radius: 13px;
  background: var(--brand-soft);
  flex: 0 0 auto;
}

.head-text h3 {
  margin: 0 0 4px;
  font-size: 16px;
  font-weight: 640;
}

.head-text p {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-muted);
}

.options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.option-card {
  height: auto;
  padding: 14px 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  border-radius: var(--radius-md);
}

.option-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  font-size: 16px;
  flex: 0 0 auto;

  &.tray {
    background: var(--brand-soft);
    color: var(--brand-strong);
  }

  &.quit {
    background: rgba(214, 69, 69, 0.12);
    color: var(--status-danger);
  }
}

.option-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;

  strong {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text-primary);
  }

  small {
    font-size: 12px;
    color: var(--text-muted);
  }
}

.chevron {
  color: var(--text-muted);
}

.foot {
  display: flex;
  justify-content: flex-end;
}
</style>
