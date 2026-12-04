<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/auth'
import { useUiStore } from '../stores/ui'
import PageHead from '../components/PageHead.vue'

const auth = useAuthStore()
const ui = useUiStore()
const router = useRouter()

const loading = ref(true)
const saving = ref(false)
const savedAt = ref('')
const live = ref(null)

const form = reactive({
  age: 24,
  gender: 'female',
  height_cm: 165,
  weight_kg: 55,
  goal: 'maintain',
  activity: 'light',
  allergies: '',
  dislikes: '',
  taste: '家常清淡',
  cook_days: 4,
  budget_note: '',
})

const goals = [
  { key: 'lose', label: '减脂', note: 'TDEE −500 kcal' },
  { key: 'gain', label: '增肌', note: 'TDEE +300 kcal' },
  { key: 'maintain', label: '维持', note: '等热量' },
  { key: 'glucose', label: '控糖', note: 'TDEE −200 kcal' },
]

const activities = [
  { key: 'sedentary', label: '久坐', note: '×1.2' },
  { key: 'light', label: '轻度', note: '×1.375' },
  { key: 'moderate', label: '中度', note: '×1.55' },
  { key: 'high', label: '高度', note: '×1.725' },
]

const allergiesList = computed(() => form.allergies.split(/[,，\s]+/).filter(Boolean))

// 前端同步预览：与后端同一套 Mifflin-St Jeor，避免"点了保存才看到数字"的落差
const preview = computed(() => {
  const age = Number(form.age) || 24
  const h = Number(form.height_cm) || 165
  const w = Number(form.weight_kg) || 55
  const f = { sedentary: 1.2, light: 1.375, moderate: 1.55, high: 1.725 }[form.activity] || 1.375
  const delta = { lose: -500, gain: 300, maintain: 0, glucose: -200 }[form.goal] ?? 0
  const bmr = 10 * w + 6.25 * h - 5 * age + (form.gender === 'male' ? 5 : -161)
  const tdee = bmr * f
  let kcal = tdee + delta
  const floor = bmr * 0.95
  if (kcal < floor) kcal = floor
  kcal = Math.round(kcal)
  const protein = Math.round(1.6 * w)
  const fat = Math.round((kcal * 0.28) / 9)
  const carb = Math.max(Math.round((kcal - protein * 4 - fat * 9) / 4), 0)
  const bmi = +(w / (h / 100) ** 2).toFixed(1)
  return {
    bmi,
    bmiLabel: bmi < 18.5 ? '偏瘦' : bmi < 24 ? '正常' : bmi < 28 ? '偏重' : '肥胖',
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    kcal,
    protein,
    fat,
    carb,
    floorApplied: kcal === Math.round(floor) && floor > tdee + delta,
  }
})

const diff = computed(() => {
  if (!live.value) return false
  const t = live.value.targets
  return t.kcal !== preview.value.kcal || t.protein_g !== preview.value.protein
})

onMounted(async () => {
  try {
    const p = await api.profile()
    live.value = p
    Object.keys(form).forEach((k) => {
      if (p[k] !== undefined && p[k] !== null) form[k] = p[k]
    })
  } catch (e) {
    ui.toast(e.message, 'bad')
  } finally {
    loading.value = false
  }
})

watch(
  () => [form.age, form.gender, form.height_cm, form.weight_kg, form.goal, form.activity],
  () => {
    savedAt.value = ''
  }
)

async function save() {
  saving.value = true
  try {
    const p = await api.saveProfile({
      ...form,
      age: Number(form.age),
      height_cm: Number(form.height_cm),
      weight_kg: Number(form.weight_kg),
      cook_days: Number(form.cook_days),
      onboarded: true,
    })
    live.value = p
    savedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    ui.toast('档案已更新，目标重新计算', 'ok')
  } catch (e) {
    ui.toast(e.message, 'bad')
  } finally {
    saving.value = false
  }
}

function logout() {
  auth.logout()
  router.replace('/login')
}
</script>

<template>
  <div class="profile">
    <PageHead
      index="06"
      en="Health Dossier"
      title="你的身体档案"
      lede="减脂不是少吃，而是把目标算准。这里用 Mifflin-St Jeor 公式估基础代谢，再按活动量与目标折算成每日配额。"
    >
      <template #aside>
        <span v-if="savedAt" class="tag tag--fresh">已保存 {{ savedAt }}</span>
        <button class="btn btn--solid btn--sm" :disabled="saving" @click="save">
          {{ saving ? '保存中…' : '保存档案' }}
        </button>
      </template>
    </PageHead>

    <div v-if="loading" class="loading">读取档案…</div>

    <div v-else class="profile__grid">
      <!-- 表单 -->
      <section class="panel form">
        <div class="form__section">
          <h2 class="form__h2">基础信息</h2>
          <div class="form__row">
            <label class="field">
              <span>年龄</span>
              <input v-model.number="form.age" class="input" type="number" min="14" max="90" />
            </label>
            <div class="field">
              <span class="field-label">性别</span>
              <div class="segmented">
                <button :class="{ on: form.gender === 'female' }" @click="form.gender = 'female'">女</button>
                <button :class="{ on: form.gender === 'male' }" @click="form.gender = 'male'">男</button>
                <button :class="{ on: form.gender === 'other' }" @click="form.gender = 'other'">不便说</button>
              </div>
            </div>
          </div>

          <div class="form__row">
            <label class="field">
              <span>身高<em>cm</em></span>
              <input v-model.number="form.height_cm" class="input" type="number" min="120" max="230" />
            </label>
            <label class="field">
              <span>体重<em>kg</em></span>
              <input v-model.number="form.weight_kg" class="input" type="number" min="30" max="250" step="0.1" />
            </label>
          </div>
        </div>

        <div class="form__section">
          <h2 class="form__h2">目标</h2>
          <div class="options">
            <button
              v-for="g in goals"
              :key="g.key"
              class="option"
              :class="{ on: form.goal === g.key }"
              @click="form.goal = g.key"
            >
              <span class="option__label">{{ g.label }}</span>
              <span class="option__note num">{{ g.note }}</span>
            </button>
          </div>
        </div>

        <div class="form__section">
          <h2 class="form__h2">日常活动量</h2>
          <div class="options options--4">
            <button
              v-for="a in activities"
              :key="a.key"
              class="option"
              :class="{ on: form.activity === a.key }"
              @click="form.activity = a.key"
            >
              <span class="option__label">{{ a.label }}</span>
              <span class="option__note num">{{ a.note }}</span>
            </button>
          </div>
        </div>

        <div class="form__section">
          <h2 class="form__h2">口味与限制</h2>
          <div class="form__row">
            <label class="field">
              <span>过敏食材<em>逗号分隔</em></span>
              <input v-model="form.allergies" class="input" placeholder="比如：花生，虾" />
            </label>
            <label class="field">
              <span>不吃的食材<em>逗号分隔</em></span>
              <input v-model="form.dislikes" class="input" placeholder="比如：香菜" />
            </label>
          </div>
          <div class="form__row">
            <label class="field">
              <span>口味偏好</span>
              <select v-model="form.taste" class="select">
                <option v-for="t in ['家常清淡', '咸鲜下饭', '微辣', '重口', '偏甜']" :key="t" :value="t">{{ t }}</option>
              </select>
            </label>
            <label class="field">
              <span>每周做饭<em>天</em></span>
              <input v-model.number="form.cook_days" class="input" type="number" min="0" max="7" />
            </label>
          </div>
          <label class="field">
            <span>预算备注<em>可留空</em></span>
            <input v-model="form.budget_note" class="input" placeholder="比如：每周 150 元" />
          </label>
          <div v-if="allergiesList.length" class="chips">
            <span class="label">已记录过敏</span>
            <span v-for="a in allergiesList" :key="a" class="tag tag--bad">{{ a }}</span>
          </div>
        </div>

        <div class="form__section form__section--foot">
          <button class="btn btn--ghost" @click="logout">退出登录</button>
          <span class="faint small">账号：{{ auth.user?.username }}</span>
        </div>
      </section>

      <!-- 结果面板 -->
      <aside class="result">
        <div class="panel calc">
          <div class="calc__head">
            <span class="label">实时计算</span>
            <span v-if="diff" class="tag tag--half">有未保存的修改</span>
            <span v-else class="tag tag--fresh">与已保存一致</span>
          </div>

          <div class="calc__targets">
            <div class="target target--main">
              <span class="label">每日热量</span>
              <span class="target__num num">{{ preview.kcal }}</span>
              <span class="target__unit">kcal</span>
            </div>
            <div class="target">
              <span class="label">蛋白质</span>
              <span class="target__num num">{{ preview.protein }}</span>
              <span class="target__unit">g</span>
            </div>
            <div class="target">
              <span class="label">脂肪</span>
              <span class="target__num num">{{ preview.fat }}</span>
              <span class="target__unit">g</span>
            </div>
            <div class="target">
              <span class="label">碳水</span>
              <span class="target__num num">{{ preview.carb }}</span>
              <span class="target__unit">g</span>
            </div>
          </div>

          <div class="calc__formula">
            <div class="calc__line">
              <span>基础代谢 BMR</span>
              <span class="num">{{ preview.bmr }} kcal</span>
            </div>
            <div class="calc__line">
              <span>日常消耗 TDEE</span>
              <span class="num">{{ preview.tdee }} kcal</span>
            </div>
            <div class="calc__line">
              <span>目标调整</span>
              <span class="num">
                {{ preview.kcal - preview.tdee > 0 ? '＋' : preview.kcal - preview.tdee < 0 ? '−' : '±' }}
                {{ Math.abs(preview.kcal - preview.tdee) }} kcal
              </span>
            </div>
          </div>

          <p v-if="preview.floorApplied" class="calc__warn">
            已触发安全下限：目标热量不低于基础代谢的 95%，不给出极端节食建议。
          </p>

          <div class="calc__bmi">
            <div>
              <span class="label">BMI</span>
              <span class="num calc__bmi-num">{{ preview.bmi }}</span>
            </div>
            <span class="tag" :class="preview.bmiLabel === '正常' ? 'tag--fresh' : 'tag--half'">
              {{ preview.bmiLabel }}
            </span>
          </div>

          <p class="calc__formula-note">
            公式：Mifflin-St Jeor · 蛋白 1.6 g/kg · 脂肪占总热量 28% · 碳水为余量
          </p>
        </div>

        <div class="panel notes">
          <h3>这套数字怎么用</h3>
          <ol>
            <li>记录 7 天饮食后，看平均值与目标线的差距，而不是单日。</li>
            <li>减脂目标下，蛋白质优先达标，能减少肌肉流失和饥饿感。</li>
            <li>食材库里的临期食材会优先进入推荐，吃对顺序同样重要。</li>
          </ol>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped lang="scss">
.loading {
  padding: 60px;
  text-align: center;
  color: var(--ink-4);
}

.small {
  font-size: 12px;
}

.profile__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(300px, 0.85fr);
  gap: 18px;
  align-items: start;
}

/* ── 表单 ─────────────────────────── */
.form {
  padding: 22px;
}

.form__section {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 24px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--line-soft);
}

.form__section:last-child {
  border-bottom: 0;
  margin-bottom: 0;
  padding-bottom: 0;
}

.form__h2 {
  font-size: 15px;
  font-family: var(--sans);
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--ink-2);
}

.form__row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.options {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.options--4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 2px;
  text-align: left;
  transition: all 0.16s var(--ease);
}

.option:hover {
  border-color: rgba(28, 26, 21, 0.3);
}

.option.on {
  border-color: var(--ink);
  background: var(--ink);
  color: var(--paper);
}

.option__label {
  font-size: 13px;
}

.option__note {
  font-size: 9.5px;
  color: var(--ink-4);
  letter-spacing: 0.02em;
}

.option.on .option__note {
  color: rgba(246, 243, 236, 0.55);
}

.chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.chips .label {
  margin-right: 4px;
}

.form__section--foot {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

/* ── 结果 ─────────────────────────── */
.result {
  position: sticky;
  top: 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.calc {
  padding: 18px;
}

.calc__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--line-soft);
}

.calc__targets {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0;
  padding: 16px 0;
  border-bottom: 1px solid var(--line-soft);
}

.target {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 8px 0;
}

.target--main {
  grid-column: 1 / -1;
  padding-bottom: 14px;
  margin-bottom: 6px;
  border-bottom: 1px dashed var(--line-soft);
}

.target__num {
  font-size: 22px;
  font-weight: 500;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.target--main .target__num {
  font-size: 44px;
}

.target__unit {
  font-size: 10.5px;
  color: var(--ink-4);
  font-family: var(--mono);
}

.calc__formula {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 14px 0;
}

.calc__line {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--ink-2);
}

.calc__line:first-child {
  color: var(--ink-3);
}

.calc__warn {
  font-size: 11.5px;
  color: var(--amber);
  background: var(--amber-soft);
  border-left: 2px solid var(--amber);
  padding: 8px 10px;
  line-height: 1.7;
  margin-bottom: 12px;
}

.calc__bmi {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--line-soft);
  padding-top: 12px;
}

.calc__bmi > div {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.calc__bmi-num {
  font-size: 18px;
}

.calc__formula-note {
  margin-top: 12px;
  font-size: 10.5px;
  color: var(--ink-4);
  line-height: 1.7;
}

.notes {
  padding: 18px;
}

.notes h3 {
  font-size: 13.5px;
  font-family: var(--sans);
  font-weight: 500;
  color: var(--ink-2);
  margin-bottom: 10px;
}

.notes ol {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.notes li {
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.8;
}

@media (max-width: 1000px) {
  .profile__grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .result {
    position: static;
  }
  .options,
  .options--4 {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 600px) {
  .form {
    padding: 16px;
  }
  .form__row {
    grid-template-columns: 1fr;
  }
  .form__section--foot {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }
}
</style>
