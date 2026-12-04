<script setup>
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useUiStore } from '../stores/ui'

const auth = useAuthStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()

const mode = ref('login')
const busy = ref(false)
const error = ref('')

const form = reactive({
  username: '',
  password: '',
  nickname: '',
})

const title = computed(() => (mode.value === 'login' ? '回来啦。' : '开始记录。'))
const sub = computed(() =>
  mode.value === 'login'
    ? '登录后继续管理你的食材与饮食。'
    : '只需一个账号，就能建立你的健康档案。'
)

function switchMode() {
  mode.value = mode.value === 'login' ? 'register' : 'login'
  error.value = ''
}

async function submit() {
  if (busy.value) return
  error.value = ''
  if (!form.username.trim() || !form.password) {
    error.value = '用户名和密码都要填一下'
    return
  }
  if (mode.value === 'register' && form.password.length < 6) {
    error.value = '密码至少 6 位'
    return
  }
  busy.value = true
  try {
    if (mode.value === 'login') {
      await auth.login(form.username.trim(), form.password)
    } else {
      await auth.register({
        username: form.username.trim(),
        password: form.password,
        nickname: form.nickname.trim(),
      })
    }
    ui.toast(mode.value === 'login' ? '欢迎回来' : '账号已创建，先花一分钟填个档案', 'ok')
    router.replace(route.query.next || '/')
  } catch (e) {
    error.value = e.message || '操作失败，请重试'
  } finally {
    busy.value = false
  }
}

async function demo() {
  form.username = 'demo'
  form.password = 'zhixian2025'
  mode.value = 'login'
  await submit()
}
</script>

<template>
  <div class="auth">
    <section class="auth__art">
      <img src="/img/hero-market.jpg" alt="牛皮纸上的新鲜猪五花、葱姜与番茄" />
      <div class="auth__veil" />
      <div class="auth__overlay">
        <div class="stamp">
          <span class="stamp__title">知鲜</span>
          <span class="stamp__meta">质检 · 第 001 号</span>
        </div>
        <div class="auth__quote">
          <h1>拍一下，<br />知鲜、知切、知吃。</h1>
          <p>
            从菜市场到餐桌，把“新不新鲜、怎么切、能做什么、吃了多少”<br class="desktop-only" />
            记成一本你自己的账。
          </p>
        </div>
        <div class="auth__specs">
          <div><span class="label">分辨率</span><span class="num">长边 1024</span></div>
          <div><span class="label">识别</span><span>20 类常见食材</span></div>
          <div><span class="label">鲜度</span><span>三级判定</span></div>
          <div><span class="label">推理</span><span class="num">Mock · 待替换</span></div>
        </div>
      </div>
    </section>

    <section class="auth__form">
      <div class="auth__inner">
        <div class="auth__brand">
          <div class="seal" aria-hidden="true"><span>鲜</span></div>
          <span class="auth__wordmark">KnowFresh</span>
        </div>

        <header class="auth__head">
          <h2>{{ title }}</h2>
          <p class="muted">{{ sub }}</p>
        </header>

        <form class="auth__fields" @submit.prevent="submit" novalidate>
          <label class="field">
            <span>用户名</span>
            <input
              v-model="form.username"
              class="input"
              type="text"
              autocomplete="username"
              placeholder="字母、数字或下划线"
              spellcheck="false"
            />
          </label>

          <label v-if="mode === 'register'" class="field">
            <span>怎么称呼你<em>可留空</em></span>
            <input v-model="form.nickname" class="input" type="text" autocomplete="nickname" placeholder="比如：阿岚" />
          </label>

          <label class="field">
            <span>密码</span>
            <input
              v-model="form.password"
              class="input"
              type="password"
              :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
              placeholder="至少 6 位"
            />
          </label>

          <p v-if="error" class="auth__error">{{ error }}</p>

          <button class="btn btn--solid btn--block auth__submit" type="submit" :disabled="busy">
            <span v-if="!busy">{{ mode === 'login' ? '登录' : '创建账号' }}</span>
            <span v-else class="auth__busy">处理中…</span>
          </button>
        </form>

        <div class="auth__alt">
          <button class="link" type="button" @click="switchMode">
            {{ mode === 'login' ? '还没有账号？注册一个' : '已经有账号？去登录' }}
          </button>
          <button v-if="mode === 'login'" class="link" type="button" @click="demo">用演示账号进入</button>
        </div>

        <footer class="auth__foot">
          <p class="faint">
            演示账号 <span class="num">demo / zhixian2025</span>，内含 9 周库存与浪费数据。
          </p>
          <p class="faint">毕业设计项目 · 图像驱动的食材全生命周期管理</p>
        </footer>
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
.auth {
  display: grid;
  grid-template-columns: minmax(0, 1.06fr) minmax(0, 1fr);
  min-height: 100vh;
}

/* ── 左：图像区 ─────────────────────────── */
.auth__art {
  position: relative;
  overflow: hidden;
  background: #2c2822;
  min-height: 340px;
}

.auth__art img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: saturate(0.86) contrast(1.02);
  transform: scale(1.02);
}

.auth__veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(20, 18, 14, 0.46) 0%, rgba(20, 18, 14, 0.08) 38%, rgba(20, 18, 14, 0.72) 100%);
}

.auth__overlay {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 34px 40px 36px;
  color: #f3efe4;
}

.stamp {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  align-self: flex-start;
  border: 1px solid rgba(243, 239, 228, 0.4);
  padding: 6px 11px;
  border-radius: 2px;
}

.stamp__title {
  font-family: var(--serif);
  font-size: 13px;
  letter-spacing: 0.34em;
}

.stamp__meta {
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: rgba(243, 239, 228, 0.62);
  text-transform: uppercase;
}

.auth__quote h1 {
  color: #f6f2e7;
  font-size: clamp(26px, 3.1vw, 42px);
  line-height: 1.34;
  letter-spacing: 0.04em;
  font-weight: 500;
  text-wrap: balance;
}

.auth__quote p {
  margin-top: 16px;
  font-size: 13px;
  line-height: 1.9;
  color: rgba(243, 239, 228, 0.72);
  max-width: 40ch;
}

.auth__specs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0;
  border-top: 1px solid rgba(243, 239, 228, 0.22);
  padding-top: 14px;
}

.auth__specs > div {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: rgba(243, 239, 228, 0.88);
}

.auth__specs .label {
  color: rgba(243, 239, 228, 0.44);
  font-size: 9.5px;
}

/* ── 右：表单区 ─────────────────────────── */
.auth__form {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48px 40px;
  background: var(--paper);
}

.auth__inner {
  width: 100%;
  max-width: 356px;
}

.auth__brand {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-bottom: 46px;
}

.seal {
  width: 30px;
  height: 30px;
  border: 1px solid var(--ink);
  display: grid;
  place-items: center;
  flex: none;
}

.seal span {
  font-family: var(--serif);
  font-size: 15px;
  line-height: 1;
}

.auth__wordmark {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: var(--ink-3);
}

.auth__head h2 {
  font-size: 30px;
  letter-spacing: 0.03em;
  font-weight: 500;
}

.auth__head p {
  margin-top: 8px;
  font-size: 13px;
}

.auth__fields {
  margin-top: 34px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.auth__submit {
  margin-top: 8px;
  height: 42px;
}

.auth__busy {
  font-size: 13px;
  letter-spacing: 0.1em;
}

.auth__error {
  font-size: 12.5px;
  color: var(--clay);
  border-left: 2px solid var(--clay);
  padding-left: 9px;
  line-height: 1.6;
}

.auth__alt {
  margin-top: 22px;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.auth__foot {
  margin-top: 56px;
  padding-top: 16px;
  border-top: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  line-height: 1.7;
}

@media (max-width: 900px) {
  .auth {
    grid-template-columns: minmax(0, 1fr);
  }

  .auth__art {
    min-height: 260px;
    max-height: 34vh;
  }

  .auth__overlay {
    padding: 22px 22px 20px;
  }

  .auth__quote h1 {
    font-size: 24px;
  }

  .auth__quote p,
  .auth__specs {
    display: none;
  }

  .auth__form {
    padding: 32px 22px 48px;
    align-items: flex-start;
  }

  .auth__brand {
    margin-bottom: 30px;
  }

  .auth__foot {
    margin-top: 36px;
  }
}

@media (max-width: 420px) {
  .desktop-only {
    display: none;
  }
}
</style>
