<script setup>
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from './stores/auth'
import ToastStack from './components/ToastStack.vue'
import { weekdayCn } from './lib/format'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const isAuthPage = computed(() => route.meta.public)

const nav = [
  { to: '/', idx: '01', label: '总览', sub: 'Today' },
  { to: '/detect', idx: '02', label: '拍一下', sub: 'Detect' },
  { to: '/inventory', idx: '03', label: '食材库', sub: 'Larder' },
  { to: '/diet', idx: '04', label: '饮食记录', sub: 'Intake' },
  { to: '/waste', idx: '05', label: '浪费分析', sub: 'Waste' },
  { to: '/profile', idx: '06', label: '我的档案', sub: 'Profile' },
]

const today = new Date()
const dateLabel = `${today.getFullYear()} · ${String(today.getMonth() + 1).padStart(2, '0')} · ${String(
  today.getDate()
).padStart(2, '0')}`

onMounted(() => auth.verify())

function go(to) {
  router.push(to)
}
</script>

<template>
  <div class="app" :class="{ 'app--bare': isAuthPage }">
    <aside v-if="!isAuthPage" class="rail">
      <div class="rail__brand" @click="go('/')">
        <div class="seal" aria-hidden="true"><span>鲜</span></div>
        <div class="rail__mark">
          <strong>知鲜</strong>
          <small>KnowFresh</small>
        </div>
      </div>

      <nav class="rail__nav" aria-label="主导航">
        <RouterLink v-for="item in nav" :key="item.to" :to="item.to" class="navitem" active-class="navitem--on">
          <span class="navitem__idx num">{{ item.idx }}</span>
          <span class="navitem__label">{{ item.label }}</span>
          <span class="navitem__sub">{{ item.sub }}</span>
        </RouterLink>
      </nav>

      <div class="rail__foot">
        <div class="engine">
          <span class="engine__dot" />
          <span>推理引擎 · Mock</span>
        </div>
        <button class="who" @click="go('/profile')">
          <span class="who__initial">{{ auth.initial }}</span>
          <span class="who__name">{{ auth.displayName }}</span>
        </button>
      </div>
    </aside>

    <main class="main">
      <header v-if="!isAuthPage" class="topbar">
        <div class="topbar__left">
          <span class="label">{{ dateLabel }}</span>
          <span class="topbar__sep" />
          <span class="topbar__wd">{{ weekdayCn(today) }}</span>
        </div>
        <div class="topbar__right">
          <span class="topbar__hint">拍一下，知鲜、知切、知吃</span>
          <button class="topbar__me" aria-label="我的档案" @click="go('/profile')">
            {{ auth.initial }}
          </button>
          <button class="btn btn--sm" @click="go('/detect')">
            <span class="cam-dot" />
            新建检测
          </button>
        </div>
      </header>

      <div class="view" :class="{ 'view--bare': isAuthPage }">
        <RouterView v-slot="{ Component }">
          <Transition name="fade" mode="out-in">
            <component :is="Component" />
          </Transition>
        </RouterView>
      </div>
    </main>

    <nav v-if="!isAuthPage" class="tabbar" aria-label="移动端导航">
      <RouterLink v-for="item in nav.slice(0, 5)" :key="item.to" :to="item.to" class="tabitem" active-class="tabitem--on">
        <span class="tabitem__idx num">{{ item.idx }}</span>
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>

    <ToastStack />
  </div>
</template>

<style scoped lang="scss">
.app {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 232px minmax(0, 1fr);
  min-height: 100vh;
}

.app--bare {
  grid-template-columns: minmax(0, 1fr);
}

/* ── 左侧导航 ─────────────────────────── */
.rail {
  position: sticky;
  top: 0;
  height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 30px 22px 22px;
  border-right: 1px solid var(--line-soft);
}

.rail__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  user-select: none;
}

.seal {
  width: 34px;
  height: 34px;
  border: 1px solid var(--ink);
  display: grid;
  place-items: center;
  position: relative;
  flex: none;
}

.seal span {
  font-family: var(--serif);
  font-size: 17px;
  line-height: 1;
  color: var(--ink);
  transform: translateY(0.5px);
}

.rail__mark {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.rail__mark strong {
  font-family: var(--serif);
  font-size: 19px;
  font-weight: 600;
  letter-spacing: 0.16em;
}

.rail__mark small {
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.22em;
  color: var(--ink-4);
  text-transform: uppercase;
}

.rail__nav {
  margin-top: 46px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.navitem {
  display: grid;
  grid-template-columns: 24px 1fr auto;
  align-items: baseline;
  gap: 2px;
  padding: 9px 10px 9px 0;
  border-left: 2px solid transparent;
  padding-left: 12px;
  margin-left: -14px;
  transition: background 0.16s var(--ease), border-color 0.16s var(--ease);
  border-radius: 0 2px 2px 0;
}

.navitem:hover {
  background: rgba(28, 26, 21, 0.035);
}

.navitem__idx {
  font-size: 9.5px;
  color: var(--ink-4);
  transition: color 0.16s var(--ease);
}

.navitem__label {
  font-size: 14px;
  color: var(--ink-2);
  letter-spacing: 0.03em;
}

.navitem__sub {
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  color: transparent;
  transition: color 0.16s var(--ease);
}

.navitem:hover .navitem__sub {
  color: var(--ink-4);
}

.navitem--on {
  border-left-color: var(--moss);
  background: rgba(74, 90, 63, 0.06);
}

.navitem--on .navitem__label {
  color: var(--ink);
  font-weight: 500;
}

.navitem--on .navitem__idx {
  color: var(--moss);
}

.rail__foot {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 18px;
  border-top: 1px solid var(--line-soft);
}

.engine {
  display: flex;
  align-items: center;
  gap: 7px;
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: var(--ink-4);
  text-transform: uppercase;
}

.engine__dot {
  width: 5px;
  height: 5px;
  background: var(--amber);
  border-radius: 50%;
  box-shadow: 0 0 0 3px rgba(154, 98, 36, 0.13);
}

.who {
  display: flex;
  align-items: center;
  gap: 9px;
  text-align: left;
  padding: 4px;
  margin: -4px;
  border-radius: 2px;
  transition: background 0.16s var(--ease);
}

.who:hover {
  background: rgba(28, 26, 21, 0.04);
}

.who__initial {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  background: var(--ink);
  color: var(--paper);
  font-family: var(--serif);
  font-size: 12px;
  border-radius: 50%;
  flex: none;
}

.who__name {
  font-size: 13px;
  color: var(--ink-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 主区 ─────────────────────────── */
.main {
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 44px 0;
  min-height: 60px;
}

.topbar__left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.topbar__sep {
  width: 16px;
  height: 1px;
  background: var(--line);
}

.topbar__wd {
  font-size: 12px;
  color: var(--ink-3);
}

.topbar__right {
  display: flex;
  align-items: center;
  gap: 18px;
}

.topbar__hint {
  font-family: var(--serif);
  font-size: 12.5px;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}

.topbar__me {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--ink);
  color: var(--paper);
  font-family: var(--serif);
  font-size: 12px;
  display: grid;
  place-items: center;
}

.cam-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  border: 1px solid currentColor;
}

.view {
  flex: 1;
  padding: 26px 44px 56px;
  max-width: 1180px;
  width: 100%;
}

.view--bare {
  padding: 0;
  max-width: none;
}

/* ── 移动端底部导航 ─────────────────────────── */
.tabbar {
  display: none;
}

@media (max-width: 980px) {
  .app {
    grid-template-columns: minmax(0, 1fr);
  }

  .rail {
    display: none;
  }

  .topbar {
    padding: 16px 20px 0;
    min-height: 52px;
  }

  .topbar__hint {
    display: none;
  }

  .topbar__me {
    width: 30px;
    height: 30px;
    font-size: 13px;
  }

  .view {
    padding: 18px 20px 96px;
  }

  .tabbar {
    display: flex;
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 60;
    height: calc(58px + env(safe-area-inset-bottom));
    padding-bottom: env(safe-area-inset-bottom);
    background: rgba(246, 243, 236, 0.94);
    backdrop-filter: blur(14px);
    border-top: 1px solid var(--line);
  }

  .tabitem {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    font-size: 11px;
    letter-spacing: 0;
    color: var(--ink-3);
  }

  .tabitem__idx {
    font-size: 8.5px;
    color: var(--ink-4);
  }

  .tabitem--on {
    color: var(--ink);
    font-weight: 500;
  }

  .tabitem--on .tabitem__idx {
    color: var(--moss);
  }
}
</style>
