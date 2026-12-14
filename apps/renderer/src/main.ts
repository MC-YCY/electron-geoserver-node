import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'ant-design-vue/dist/reset.css'
import './styles/tokens.scss'
import './styles/global.scss'
import './styles/antd/index.scss'
import App from './App.vue'
import router from './router'
import { useThemeStore } from './stores/theme'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
// 挂载前先应用主题，避免亮/暗首屏闪烁
useThemeStore(pinia)
app.use(router)
app.mount('#app')
