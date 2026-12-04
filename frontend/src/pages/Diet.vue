<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { api } from '../lib/api'
import { useUiStore } from '../stores/ui'
import { formatDate } from '../lib/format'
import PageHead from '../components/PageHead.vue'
import MeterRow from '../components/MeterRow.vue'
import EmptyBlock from '../components/EmptyBlock.vue'

const ui = useUiStore()

const loading = ref(true)
const intake = ref(null)
const meals = ref([])
const busy = ref(false)
const showForm = ref(false)

const form = reactive({
  meal_date: new Date().toISOString().slice(0, 10),
  meal_type: '午餐',
  title: '',
  kcal: '',
  protein: '',
  fat: '',
  carb: '',
  fiber: '',
})

const presets = [
  { title: '番茄炒蛋配米饭', kcal: 480, protein: 21, fat: 14, carb: 58, fiber: 5 },
  { title: '鸡胸肉沙拉', kcal: 380, protein: 34, fat: 16, carb: 24, fiber: 7 },
  { title: '清蒸鲈鱼 + 小白菜', kcal: 420, protein: 30, fat: 12, carb: 38, fiber: 4 },
  { title: '香菇滑鸡饭', kcal: 510, protein: 29, fat: 20, carb: 46, fiber: 6 },
]

const today = computed(() => intake.value?.series[intake.value.series.length - 1])
const targets = computed(() => intake.value?.targets || {})

const chart = computed(() => {
  const series = intake.value?.series || []
  if (!series.length) return null
  const w = 640
  const h = 150
  const padL = 0
  const padR = 0
  const maxKcal = Math.max(targets.value.kcal || 0, ...series.map((s) => s.kcal)) * 1.18
  const stepX = (w - padL - padR) / Math.max(series.length - 1, 1)
  const y = (v) => h - (v / maxKcal) * h
  const points = series.map((s, i) => `${padL + i * stepX},${y(s.kcal)}`).join(' ')
  const area = `M0,${h} L${points.split(' ').join(' L')} L${w},${h} Z`
  return { w, h, points, area, stepX, padL, y, targetY: y(targets.value.kcal || 0), series }
})

const byDay = computed(() => {
  const map = new Map()
  for (const m of meals.value) {
    if (!map.has(m.meal_date)) map.set(m.meal_date, [])
    map.get(m.meal_date).push(m)
  }
  return [...map.entries()].slice(0, 7)
})

const todayMeals = computed(() => byDay.value.find(([d]) => d === new Date().toISOString().slice(0, 10))?.[1] || [])

onMounted(async () => {
  try {
    const [i, m] = await Promise.all([api.intake(14), api.meals(14)])
    intake.value = i
    meals.value = m
  } catch (e) {
    ui.toast(e.message, 'bad')
  } finally {
    loading.value = false
  }
})

function applyPreset(p) {
  form.title = p.title
  form.kcal = p.kcal
  form.protein = p.protein
  form.fat = p.fat
  form.carb = p.carb
  form.fiber = p.fiber
}

async function submit() {
  if (!form.title.trim()) {
    ui.toast('给这一餐起个名字', 'warn')
    return
  }
  busy.value = true
  try {
    await api.addMeal({
      meal_date: form.meal_date,
      meal_type: form.meal_type,
      title: form.title.trim(),
      kcal: Number(form.kcal) || 0,
      protein: Number(form.protein) || 0,
      fat: Number(form.fat) || 0,
      carb: Number(form.carb) || 0,
      fiber: Number(form.fiber) || 0,
    })
    const [i, m] = await Promise.all([api.intake(14), api.meals(14)])
    intake.value = i
    meals.value = m
    showForm.value = false
    form.title = ''
    form.kcal = form.protein = form.fat = form.carb = form.fiber = ''
    ui.toast('已记入今日摄入', 'ok')
  } catch (e) {
    ui.toast(e.message, 'bad')
  } finally {
    busy.value = false
  }
}

async function del(meal) {
  try {
    await api.del(`/meals/${meal.id}`)
    const [i, m] = await Promise.all([api.intake(14), api.meals(14)])
    intake.value = i
    meals.value = m
  } catch (e) {
    ui.toast(e.message, 'bad')
  }
}

const deficit = computed(() => {
  if (!today.value || !targets.value.kcal) return 0
  return targets.value.kcal - today.value.kcal
})
</script>

<template>
  <div class="diet">
    <PageHead
      index="04"
      en="Intake Journal"
      title="吃了多少，记下来"
      lede="这里对应论文里的「摄入追踪」：每日热量与蛋白对照目标，缺口一目了然。菜谱营养联动在第三阶段接入。"
    >
      <template #aside>
        <button class="btn btn--solid btn--sm" @click="showForm = !showForm">
          {{ showForm ? '收起' : '＋ 记一餐' }}
        </button>
      </template>
    </PageHead>

    <div v-if="loading" class="loading">读取饮食记录…</div>

    <template v-else-if="intake">
      <div class="diet__grid">
        <section class="panel today">
          <div class="panel-head">
            <div>
              <h2>今天</h2>
              <p class="sub">{{ formatDate(new Date().toISOString(), true) }}</p>
            </div>
            <span class="tag" :class="deficit >= 0 ? 'tag--fresh' : 'tag--bad'">
              {{ deficit >= 0 ? `还可摄入 ${Math.round(deficit)} kcal` : `超出 ${Math.round(-deficit)} kcal` }}
            </span>
          </div>

          <div class="today__food" v-if="today">
            <div class="big-row">
              <div>
                <p class="label">已摄入 / kcal</p>
                <p class="big num">{{ today.kcal }}</p>
              </div>
              <div class="today__target">
                <p class="label">目标</p>
                <p class="num today__targetnum">{{ targets.kcal }}</p>
              </div>
            </div>

            <div class="meters">
              <MeterRow label="蛋白质" :value="today.protein" :target="targets.protein_g" unit="g" tone="moss" />
              <MeterRow label="脂肪" :value="today.fat" :target="targets.fat_g" unit="g" tone="clay" />
              <MeterRow label="碳水" :value="today.carb" :target="targets.carb_g" unit="g" tone="ink" />
              <MeterRow label="膳食纤维" :value="today.fiber" :target="targets.fiber_g" unit="g" tone="water" />
            </div>

            <p class="today__advice" v-if="today.protein < targets.protein_g * 0.7">
              今天蛋白质还差 <b class="num">{{ Math.round(targets.protein_g - today.protein) }} g</b>。
              一个鸡蛋约 6 g，一块鸡胸约 25 g——晚餐可以补一份。
            </p>
            <p class="today__advice" v-else>
              蛋白质今天达标了。{{ deficit > 0 ? '剩余热量可以留给水果或坚果。' : '' }}
            </p>
          </div>

          <ul class="today__list" v-if="todayMeals.length">
            <li v-for="m in todayMeals" :key="m.id">
              <span class="mealtype">{{ m.meal_type }}</span>
              <span class="today__list-title">{{ m.title }}</span>
              <span class="num faint">{{ m.kcal }} kcal</span>
              <button class="del" @click="del(m)" aria-label="删除这条记录">✕</button>
            </li>
          </ul>
          <EmptyBlock v-else title="今天还没记录" hint="手动补一餐，或等菜谱模块上线后一键写入。" />
        </section>

        <section class="panel trend">
          <div class="panel-head">
            <div>
              <h2>近 14 天热量</h2>
              <p class="sub">灰线为目标值 · 单位 kcal</p>
            </div>
            <span class="tag tag--plain num">平均 {{ intake.avg_kcal }}</span>
          </div>
          <div class="trend__chart" v-if="chart">
            <svg :viewBox="`0 0 ${chart.w} ${chart.h + 26}`" preserveAspectRatio="none" class="trend__svg">
              <line x1="0" :y1="chart.targetY" :x2="chart.w" :y2="chart.targetY" class="trend__target" />
              <path :d="chart.area" class="trend__area" />
              <polyline :points="chart.points" class="trend__line" />
              <circle
                v-for="(s, i) in chart.series"
                :key="i"
                :cx="chart.padL + i * chart.stepX"
                :cy="chart.y(s.kcal)"
                r="2"
                class="trend__dot"
              />
            </svg>
            <div class="trend__axis">
              <span v-for="(s, i) in chart.series" :key="i" class="num">{{ i % 2 === 0 ? s.label : '' }}</span>
            </div>
          </div>
          <div class="trend__foot">
            <div class="trend__stat">
              <span class="label">平均蛋白</span>
              <span class="num">{{ intake.avg_protein }} g</span>
            </div>
            <div class="trend__stat">
              <span class="label">记录天数</span>
              <span class="num">{{ intake.series.filter((s) => s.meals > 0).length }} / 14</span>
            </div>
            <div class="trend__stat">
              <span class="label">目标蛋白</span>
              <span class="num">{{ targets.protein_g }} g</span>
            </div>
          </div>
        </section>
      </div>

      <!-- 记一餐 -->
      <Transition name="expand">
        <section v-if="showForm" class="panel form">
          <div class="panel-head">
            <div>
              <h2>记一餐</h2>
              <p class="sub">不确定数值时，可以直接套用常见参考值</p>
            </div>
          </div>
          <div class="form__body">
            <div class="form__presets">
              <span class="label">快速填入</span>
              <div class="form__preset-list">
                <button v-for="p in presets" :key="p.title" class="preset" @click="applyPreset(p)">
                  {{ p.title }}
                  <em class="num">{{ p.kcal }} kcal</em>
                </button>
              </div>
            </div>

            <div class="form__grid">
              <label class="field form__title">
                <span>名称</span>
                <input v-model="form.title" class="input" placeholder="比如：番茄炒蛋配米饭" />
              </label>
              <label class="field">
                <span>日期</span>
                <input v-model="form.meal_date" class="input" type="date" />
              </label>
              <label class="field">
                <span>餐次</span>
                <select v-model="form.meal_type" class="select">
                  <option v-for="t in ['早餐', '午餐', '晚餐', '加餐']" :key="t" :value="t">{{ t }}</option>
                </select>
              </label>
              <label class="field">
                <span>热量<em>kcal</em></span>
                <input v-model="form.kcal" class="input" type="number" min="0" />
              </label>
              <label class="field">
                <span>蛋白质<em>g</em></span>
                <input v-model="form.protein" class="input" type="number" min="0" step="0.1" />
              </label>
              <label class="field">
                <span>脂肪<em>g</em></span>
                <input v-model="form.fat" class="input" type="number" min="0" step="0.1" />
              </label>
              <label class="field">
                <span>碳水<em>g</em></span>
                <input v-model="form.carb" class="input" type="number" min="0" step="0.1" />
              </label>
              <label class="field">
                <span>膳食纤维<em>g</em></span>
                <input v-model="form.fiber" class="input" type="number" min="0" step="0.1" />
              </label>
            </div>

            <div class="form__foot">
              <button class="btn" @click="showForm = false">取消</button>
              <button class="btn btn--solid" :disabled="busy" @click="submit">{{ busy ? '保存中…' : '保存' }}</button>
            </div>
          </div>
        </section>
      </Transition>

      <!-- 历史流水 -->
      <section class="panel journal">
        <div class="panel-head">
          <div>
            <h2>饮食流水</h2>
            <p class="sub">近 14 天</p>
          </div>
        </div>

        <div v-if="byDay.length" class="journal__body">
          <div v-for="[day, list] in byDay" :key="day" class="jday">
            <div class="jday__head">
              <span class="jday__date">{{ formatDate(day, true) }}</span>
              <span class="jday__sum num">{{ list.reduce((s, m) => s + m.kcal, 0) }} kcal</span>
            </div>
            <ul class="jday__list">
              <li v-for="m in list" :key="m.id">
                <span class="mealtype mealtype--sm">{{ m.meal_type }}</span>
                <span class="jday__title">{{ m.title }}</span>
                <span class="jday__macro num faint">P{{ m.protein }} · F{{ m.fat }} · C{{ m.carb }}</span>
                <span class="num">{{ m.kcal }}</span>
                <button class="del" @click="del(m)" aria-label="删除">✕</button>
              </li>
            </ul>
          </div>
        </div>
        <EmptyBlock v-else title="还没有饮食流水" hint="记下第一餐，趋势图才会开始有形状。" />
      </section>
    </template>
  </div>
</template>

<style scoped lang="scss">
.loading {
  padding: 60px;
  text-align: center;
  color: var(--ink-4);
}

.sub {
  font-size: 11.5px;
  color: var(--ink-4);
  margin-top: 3px;
  font-family: var(--mono);
  letter-spacing: 0.04em;
}

.big {
  font-size: 42px;
  line-height: 1.05;
  font-weight: 500;
  letter-spacing: -0.04em;
}

.diet__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 18px;
}

/* 今日 */
.today__food {
  padding: 20px 22px 6px;
}

.big-row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}

.today__target {
  text-align: right;
}

.today__targetnum {
  font-size: 17px;
  color: var(--ink-2);
}

.meters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 15px 22px;
  margin: 22px 0 4px;
}

.today__advice {
  margin-top: 18px;
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.8;
  border-left: 2px solid var(--line);
  padding-left: 11px;
}

.today__list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0 22px 18px;
}

.today__list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid var(--line-soft);
  font-size: 12.5px;
}

.today__list li:last-child {
  border-bottom: 0;
}

.today__list-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mealtype {
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: var(--ink-3);
  border: 1px solid var(--line);
  padding: 1px 5px;
  flex: none;
}

.mealtype--sm {
  font-size: 9px;
}

.del {
  color: var(--ink-4);
  font-size: 10px;
  padding: 2px 4px;
  opacity: 0;
  transition: opacity 0.15s var(--ease), color 0.15s var(--ease);
}

li:hover .del {
  opacity: 1;
}

.del:hover {
  color: var(--clay);
}

/* 趋势 */
.trend__chart {
  padding: 20px 22px 0;
}

.trend__svg {
  width: 100%;
  height: 150px;
  overflow: visible;
}

.trend__target {
  stroke: rgba(28, 26, 21, 0.26);
  stroke-width: 1;
  stroke-dasharray: 3 4;
}

.trend__area {
  fill: rgba(74, 90, 63, 0.07);
}

.trend__line {
  fill: none;
  stroke: var(--moss);
  stroke-width: 1.4;
  stroke-linejoin: round;
}

.trend__dot {
  fill: var(--paper);
  stroke: var(--moss);
  stroke-width: 1;
}

.trend__axis {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 9px;
  color: var(--ink-4);
}

.trend__axis span {
  flex: 1;
  text-align: center;
}

.trend__foot {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border-top: 1px solid var(--line-soft);
  margin-top: 14px;
}

.trend__stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 14px 22px;
  border-right: 1px solid var(--line-soft);
  font-size: 13px;
}

.trend__stat:last-child {
  border-right: 0;
}

/* 表单 */
.form {
  margin-top: 18px;
}

.form__body {
  padding: 18px 22px 20px;
}

.form__presets {
  display: flex;
  gap: 14px;
  align-items: baseline;
  padding-bottom: 16px;
  margin-bottom: 18px;
  border-bottom: 1px dashed var(--line);
  flex-wrap: wrap;
}

.form__preset-list {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.preset {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  border: 1px solid var(--line);
  padding: 4px 9px;
  font-size: 12px;
  border-radius: 2px;
  transition: all 0.15s var(--ease);
}

.preset:hover {
  border-color: var(--moss);
  background: rgba(74, 90, 63, 0.05);
}

.preset em {
  font-style: normal;
  font-size: 10px;
  color: var(--ink-4);
}

.form__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.form__title {
  grid-column: span 2;
}

.form__foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}

/* 流水 */
.journal {
  margin-top: 18px;
}

.journal__body {
  padding: 4px 22px 18px;
}

.jday {
  padding: 14px 0;
  border-bottom: 1px solid var(--line-soft);
}

.jday:last-child {
  border-bottom: 0;
}

.jday__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 6px;
}

.jday__date {
  font-family: var(--serif);
  font-size: 13.5px;
}

.jday__sum {
  font-size: 11px;
  color: var(--ink-3);
}

.jday__list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.jday__list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  font-size: 12.5px;
}

.jday__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.jday__macro {
  font-size: 10.5px;
}

.expand-enter-active,
.expand-leave-active {
  transition: opacity 0.2s var(--ease), transform 0.24s var(--ease);
}
.expand-enter-from,
.expand-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (max-width: 1020px) {
  .diet__grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .form__grid {
    grid-template-columns: 1fr 1fr;
  }
  .form__title {
    grid-column: span 2;
  }
}

@media (max-width: 640px) {
  .form__grid {
    grid-template-columns: 1fr;
  }
  .form__title {
    grid-column: span 1;
  }
  .big {
    font-size: 34px;
  }
  .meters {
    gap: 13px 16px;
  }
  .jday__macro {
    display: none;
  }
  .journal__body,
  .form__body {
    padding-left: 16px;
    padding-right: 16px;
  }
  .today__list {
    padding-left: 16px;
    padding-right: 16px;
  }
  .trend__chart {
    padding: 14px 16px 0;
  }
  .panel-head {
    padding: 16px 16px 12px;
  }
  .today__food {
    padding: 16px 16px 4px;
  }
}
</style>
