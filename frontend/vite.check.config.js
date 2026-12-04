import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'

// 仅用于「无浏览器环境」的渲染验收：按客户端模式把入口打成 ESM 库。
// 不参与正式构建（正式构建见 vite.config.js）。
export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: resolve(__dirname, 'src/harness.js'),
      formats: ['es'],
      fileName: () => 'harness.mjs',
    },
    outDir: '.check-dist',
    emptyOutDir: true,
    minify: false,
    rollupOptions: { external: ['vue', 'pinia', 'vue-router'] },
  },
})
