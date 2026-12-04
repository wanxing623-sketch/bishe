/**
 * 页面渲染验收：把 Vue 应用真实挂载在 jsdom 里，直连本地 FastAPI 读取真实数据。
 * 用法：先启动 backend(8000)，再 `node scripts/render-check.mjs`
 */
import { JSDOM } from 'jsdom'

const BASE = 'http://127.0.0.1:8000'
const routes = ['/', '/detect', '/inventory', '/diet', '/waste', '/profile', '/login']

const loginRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'demo', password: 'zhixian2025' }),
})
const login = await loginRes.json()
if (login.code !== 0) throw new Error('演示账号登录失败: ' + login.message)
const token = login.data.access_token

const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
  url: 'http://localhost:5173/',
  pretendToBeVisual: true,
})
const { window } = dom
for (const [k, v] of Object.entries({
  window,
  document: window.document,
  location: window.location,
  history: window.history,
  localStorage: window.localStorage,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  Element: window.Element,
  Node: window.Node,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: (cb) => setTimeout(cb, 0),
  cancelAnimationFrame: clearTimeout,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  CSS: { supports: () => true },
})) {
  try {
    globalThis[k] = v
  } catch {
    Object.defineProperty(globalThis, k, { value: v, configurable: true })
  }
}
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })
window.scrollTo = () => {}

localStorage.setItem('zx_token', token)
localStorage.setItem('zx_user', JSON.stringify(login.data.user))

const realFetch = globalThis.fetch
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url)
  if (u.startsWith('/api') || u.startsWith(BASE)) {
    return realFetch(u.startsWith('http') ? u : BASE + u, {
      ...opts,
      headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` },
    })
  }
  return new Response('', { status: 200 })
}
window.fetch = globalThis.fetch

const errors = []
window.addEventListener('error', (e) => errors.push('window.error: ' + (e.error?.stack || e.message)))
const origError = console.error
console.error = (...args) => {
  const msg = args.map((a) => (a && a.stack ? a.stack : String(a))).join(' ')
  if (!/Not implemented|Could not parse CSS|jsdom|v-scx|Server rendering context/i.test(msg)) {
    errors.push('console.error: ' + msg.split('\n')[0])
  }
}
const origWarn = console.warn
console.warn = (...args) => {
  const msg = args.join(' ')
  if (/Vue warn/.test(msg) && !/v-scx|Server rendering/.test(msg)) errors.push('Vue warn: ' + msg.slice(0, 200))
}

// 让 SSR 版组件在客户端上下文中工作：提供空的 ssrContext
const vue = await import('vue')
// SSR 构建的组件会注入 ssrContext；这里提供一个全局 provider 让它在客户端可挂载
const { boot } = await import('../.check-dist/harness.mjs')

let failed = 0
for (const path of routes) {
  errors.length = 0
  try {
    const { app, router, nextTick } = boot()
    await router.replace(path)
    await router.isReady()
    const root = document.getElementById('app')
    root.innerHTML = ''
    app.mount(root)
    for (let i = 0; i < 18; i++) {
      await new Promise((r) => setTimeout(r, 100))
      await nextTick()
    }
    const text = root.textContent.replace(/\s+/g, ' ').trim()
    const ok = text.length > 60 && errors.length === 0
    if (!ok) failed++
    console.log(`\n${ok ? '✓' : '✗'} ${path}  (${text.length} 字)`)
    console.log('   ', text.slice(0, 260))
    if (errors.length) console.log('    错误:', errors.slice(0, 2))
    app.unmount()
  } catch (e) {
    failed++
    console.log(`\n✗ ${path} 挂载异常:`, e.stack?.split('\n').slice(0, 3).join(' | '))
  }
}

console.log(`\n${failed ? `${failed} 个页面存在问题` : '全部页面渲染通过'}`)
process.exit(failed ? 1 : 0)
