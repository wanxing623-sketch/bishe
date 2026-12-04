import { createRouter, createWebHistory } from 'vue-router'
import { getToken } from './lib/api'

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('./pages/Auth.vue'),
    meta: { public: true, title: '登录' },
  },
  {
    path: '/',
    name: 'overview',
    component: () => import('./pages/Overview.vue'),
    meta: { title: '总览' },
  },
  {
    path: '/detect',
    name: 'detect',
    component: () => import('./pages/Detect.vue'),
    meta: { title: '检测' },
  },
  {
    path: '/inventory',
    name: 'inventory',
    component: () => import('./pages/Inventory.vue'),
    meta: { title: '库存' },
  },
  {
    path: '/diet',
    name: 'diet',
    component: () => import('./pages/Diet.vue'),
    meta: { title: '饮食' },
  },
  {
    path: '/waste',
    name: 'waste',
    component: () => import('./pages/Waste.vue'),
    meta: { title: '浪费分析' },
  },
  {
    path: '/profile',
    name: 'profile',
    component: () => import('./pages/Profile.vue'),
    meta: { title: '档案' },
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach((to) => {
  if (!to.meta.public && !getToken()) {
    return { name: 'login', query: { next: to.fullPath } }
  }
  if (to.name === 'login' && getToken()) {
    return { name: 'overview' }
  }
  document.title = to.meta.title ? `${to.meta.title} · 知鲜` : '知鲜 KnowFresh'
  return true
})

export default router
