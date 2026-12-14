import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'ant-design-vue/dist/reset.css'
import './styles/tokens.scss'
import './styles/global.scss'
import './styles/antd/index.scss'
import App from './App.vue'
import router from './router'
import { registerGuards } from './router/guards'
import { useRuntimeStore } from './stores/runtime'
import { useThemeStore } from './stores/theme'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
// 挂载前先应用主题，避免亮/暗首屏闪烁
useThemeStore(pinia)

// 业务页准入：服务端未就绪 → /startup（守卫在首个导航前注册）
registerGuards(router, pinia)
// 启动状态只订阅一次，供启动页与 App 的"运行中掉线"兜底共用
void useRuntimeStore(pinia).init()

app.use(router)
app.mount('#app')
