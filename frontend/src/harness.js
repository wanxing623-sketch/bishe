// 仅用于本地无浏览器环境下的渲染验收脚本（不参与打包）
import { createApp, nextTick } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'

export function boot() {
  const app = createApp(App)
  app.use(createPinia())
  app.use(router)
  return { app, router, nextTick }
}
