<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/auth'
import { formatDate, greeting, money, relativeDays } from '../lib/format'
import PageHead from '../components/PageHead.vue'
import FreshTag from '../components/FreshTag.vue'
import MeterRow from '../components/MeterRow.vue'
import EmptyBlock from '../components/EmptyBlock.vue'

const auth = useAuthStore()
const router = useRouter()

const loading = ref(true)
const overview = ref(null)
const priority = ref([])
const recent = ref([])
const error = ref('')

const now = new Date()

const ratioKcal = computed(() => {
  const t = overview.value?.targets
  const d = overview.value?.today
  if (!t || !d) return 0
  return Math.round((d.kcal / t.kcal) * 100)
})

const remaining = computed(() => {
  const t = overview.value?.targets
  const d = overview.value?.today
  return Math.max(0, Math.round((t?.kcal || 0) - (d?.kcal || 0)))
})

const lastDetection = computed(() => recent.value[0] || null)

const soonest = computed(() => priority.value[0] || null)

const wastePerWeek = computed(() => {
  const w = overview.value?.waste_30d
  return w ? (w.amount / 30) * 7 : 0
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [ov, pr, hist] = await Promise.all([api.overview(), api.priority(5), api.detectHistory(4)])
    overview.value = ov
    priority.value = pr
    recent.value = hist
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}

onMounted(load)

function goDetect() {
  router.push('/detect')
}
</script>

<template>
  <div class="overview">
    <PageHead
      index="01"
      en="Today / Ledger"
      :title="`${greeting()}，${auth.displayName}`"
      lede="这是你的厨房台账。先看今天该吃什么，再看冰箱里有没有要抢救的食材。"
    >
      <template #aside>
        <button class="btn btn--sm" @click="load">刷新</button>
      </template>
    </PageHead>

    <div v-if="loading" class="skeleton-grid">
      <div v-for="i in 3" :key="i" class="skeleton" />
    </div>

    <div v-else-if="error" class="error-note">
      <p>{{ error }}</p>
      <button class="btn btn--sm" @click="load">重试</button>
    </div>

    <template v-else>
      <div class="grid-top">
        <!-- 今日营养 -->
        <section class="panel nutrition">
          <div class="panel-head">
            <div>
              <h2>今日摄入</h2>
              <p class="sub">目标按档案实时计算</p>
            </div>
            <span class="tag tag--plain num">{{ now.getMonth() + 1 }}/{{ now.getDate() }}</span>
          </div>

          <div class="nutrition__hero">
            <div class="gauge">
              <svg viewBox="0 0 120 120" class="gauge__svg" aria-hidden="true">
                <circle cx="60" cy="60" r="52" class="gauge__track" />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  class="gauge__value"
                  :style="{ strokeDashoffset: 327 - (327 * Math.min(ratioKcal, 100)) / 100 }"
                />
              </svg>
              <div class="gauge__center">
                <span class="num gauge__pct">{{ ratioKcal }}<i>%</i></span>
                <span class="gauge__of">of daily target</span>
              </div>
            </div>
            <div class="nutrition__readout">
              <p class="label">热量 / kcal</p>
              <p class="big num">{{ overview.today.kcal }}</p>
              <p class="muted small">
                今日目标 {{ overview.targets.kcal }} kcal，{{
                  overview.today.kcal > overview.targets.kcal
                    ? `已超出 ${overview.today.kcal - overview.targets.kcal} kcal`
                    : `还可摄入 ${remaining} kcal`
                }}
              </p>
              <div class="nutrition__chips">
                <span class="tag tag--plain">{{ overview.today.meals }} 餐已记录</span>
                <span class="tag tag--plain">{{ overview.targets.bmi_label }} · BMI {{ overview.targets.bmi }}</span>
              </div>
            </div>
          </div>

          <div class="nutrition__meters">
            <MeterRow label="蛋白质" :value="overview.today.protein" :target="overview.targets.protein_g" unit="g" tone="moss" />
            <MeterRow label="脂肪" :value="overview.today.fat" :target="overview.targets.fat_g" unit="g" tone="clay" />
            <MeterRow label="碳水" :value="overview.today.carb" :target="overview.targets.carb_g" unit="g" tone="ink" />
            <MeterRow label="膳食纤维" :value="overview.today.fiber || 0" :target="overview.targets.fiber_g" unit="g" tone="water" />
          </div>

          <div class="nutrition__foot">
            <RouterLink to="/diet" class="link">去记录一餐</RouterLink>
            <span class="faint">基础代谢 {{ overview.targets.bmr }} kcal · 日常消耗 {{ overview.targets.tdee }} kcal</span>
          </div>
        </section>

        <!-- 优先吃 -->
        <section class="panel priority">
          <div class="panel-head">
            <div>
              <h2>优先吃这些</h2>
              <p class="sub">按剩余天数排序，别让它们坏在冰箱里</p>
            </div>
            <RouterLink to="/inventory" class="btn btn--ghost btn--sm">全部</RouterLink>
          </div>

          <ul v-if="priority.length" class="priority__list">
            <li v-for="item in priority" :key="item.id">
              <RouterLink :to="`/inventory?focus=${item.id}`" class="priority__row">
                <span class="priority__thumb">
                  <img v-if="item.image_url" :src="item.image_url" :alt="item.name" loading="lazy" />
                  <span v-else class="priority__ph">{{ item.name.slice(0, 1) }}</span>
                </span>
                <span class="priority__body">
                  <span class="priority__name">
                    {{ item.name }}
                    <em v-if="item.part" class="faint">{{ item.part }}</em>
                  </span>
                  <span class="priority__meta muted">
                    {{ item.category }} · {{ item.quantity }}{{ item.unit }}
                  </span>
                </span>
                <span
                  class="priority__days"
                  :class="{ 'is-soon': item.days_left <= 2, 'is-expired': item.days_left < 0 }"
                >
                  {{ relativeDays(item.days_left) }}
                </span>
              </RouterLink>
            </li>
          </ul>

          <EmptyBlock
            v-else
            title="冰箱是空的"
            hint="拍一张买菜结果，或者手动添加几条库存，这里就会开始替你记事。"
          >
            <button class="btn btn--sm" @click="goDetect">去检测</button>
          </EmptyBlock>

          <div v-if="soonest" class="priority__foot">
            <div class="recipe-hint">
              <span class="label">建议</span>
              <p>今晚优先用掉 <b>{{ soonest.name }}</b>，可以配一份绿叶菜做减脂餐。</p>
            </div>
          </div>
        </section>

        <!-- 浪费摘要 -->
        <section class="panel waste-mini">
          <div class="panel-head">
            <div>
              <h2>浪费账</h2>
              <p class="sub">近 30 天</p>
            </div>
            <RouterLink to="/waste" class="btn btn--ghost btn--sm">分析</RouterLink>
          </div>
          <div class="waste-mini__body">
            <p class="label">金额 / 元</p>
            <p class="big num">{{ money(overview.waste_30d.amount) }}</p>
            <p class="muted small">
              {{ overview.waste_30d.count }} 次丢弃 · 折合每周约
              <b class="num">{{ money(wastePerWeek) }}</b> 元
            </p>
            <div class="waste-mini__bar">
              <span :style="{ width: `${Math.min(100, overview.waste_30d.amount * 1.2)}%` }" />
            </div>
            <p class="waste-mini__note faint">
              每周少浪费一顿肉，一年可以省下约
              <span class="num">{{ Math.round(wastePerWeek * 52) }}</span> 元。
            </p>
          </div>
        </section>
      </div>

      <div class="grid-bottom">
        <!-- 最近一次检测：检验单样式 -->
        <section class="panel slip">
          <div class="panel-head">
            <div>
              <h2>最近一次检验</h2>
              <p class="sub">Detection slip</p>
            </div>
            <RouterLink to="/detect" class="btn btn--sm">再拍一次</RouterLink>
          </div>

          <div v-if="lastDetection" class="slip__body">
            <div class="slip__image">
              <img v-if="lastDetection.image_url" :src="lastDetection.image_url" :alt="lastDetection.ingredient" />
              <div v-else class="slip__image-ph">无图</div>
              <span class="slip__stamp">{{ lastDetection.freshness_level }}</span>
            </div>

            <div class="slip__data">
              <div class="slip__title">
                <h3>{{ lastDetection.ingredient }}</h3>
                <span v-if="lastDetection.part" class="tag tag--plain">{{ lastDetection.part }}</span>
                <FreshTag :level="lastDetection.freshness_level" />
              </div>

              <dl class="slip__facts">
                <div>
                  <dt class="label">鲜度指数</dt>
                  <dd class="num">{{ lastDetection.freshness_score }}<small>/100</small></dd>
                </div>
                <div>
                  <dt class="label">置信度</dt>
                  <dd class="num">{{ Math.round(lastDetection.confidence * 100) }}<small>%</small></dd>
                </div>
                <div>
                  <dt class="label">类别</dt>
                  <dd>{{ lastDetection.category }}</dd>
                </div>
                <div>
                  <dt class="label">时间</dt>
                  <dd class="num">{{ formatDate(lastDetection.created_at) }}</dd>
                </div>
              </dl>

              <div class="slip__advice">
                <p><span class="label">储存</span>{{ lastDetection.storage_advice }}</p>
                <p><span class="label">建议</span>{{ lastDetection.risk_tips }}</p>
              </div>
            </div>
          </div>

          <EmptyBlock v-else title="还没有检测记录" hint="拿一张食材照片试试，结果会以检验单的形式存下来。">
            <button class="btn btn--moss btn--sm" @click="goDetect">拍一下</button>
          </EmptyBlock>
        </section>

        <!-- 最近记录 -->
        <section class="panel recent">
          <div class="panel-head">
            <div>
              <h2>最近检验</h2>
              <p class="sub">按时间倒序</p>
            </div>
          </div>
          <ul v-if="recent.length > 1" class="recent__list">
            <li v-for="rec in recent.slice(1)" :key="rec.record_id">
              <RouterLink :to="`/detect?record=${rec.record_id}`" class="recent__row">
                <span class="recent__thumb">
                  <img v-if="rec.image_url" :src="rec.image_url" :alt="rec.ingredient" loading="lazy" />
                </span>
                <span class="recent__body">
                  <span class="recent__name">{{ rec.ingredient }}</span>
                  <span class="recent__time faint num">{{ formatDate(rec.created_at) }}</span>
                </span>
                <FreshTag :level="rec.freshness_level" :dot="false" />
              </RouterLink>
            </li>
          </ul>
          <EmptyBlock v-else title="再多拍几张" hint="历史记录会自动按时间整理，方便你比较同一食材的变化。" />
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.overview {
  padding-bottom: 8px;
}

.sub {
  font-size: 11.5px;
  color: var(--ink-4);
  margin-top: 3px;
  font-family: var(--mono);
  letter-spacing: 0.06em;
}

.big {
  font-size: 40px;
  line-height: 1.1;
  font-weight: 500;
  letter-spacing: -0.03em;
}

.small {
  font-size: 12.5px;
  line-height: 1.7;
}

.skeleton-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
}

.skeleton {
  height: 320px;
  background: rgba(28, 26, 21, 0.04);
  border-radius: 3px;
  animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
  50% {
    opacity: 0.55;
  }
}

.error-note {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--clay);
  background: var(--clay-soft);
  color: var(--clay);
  font-size: 13px;
  border-radius: 2px;
}

.grid-top {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr) minmax(240px, 0.78fr);
  gap: 18px;
  align-items: stretch;
}

.grid-bottom {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  gap: 18px;
  margin-top: 18px;
}

/* ── 今日摄入 ─────────────────────────── */
.nutrition__hero {
  display: flex;
  align-items: center;
  gap: 26px;
  padding: 22px 22px 6px;
}

.gauge {
  position: relative;
  width: 118px;
  height: 118px;
  flex: none;
}

.gauge__svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.gauge__track {
  fill: none;
  stroke: rgba(28, 26, 21, 0.08);
  stroke-width: 2;
}

.gauge__value {
  fill: none;
  stroke: var(--moss);
  stroke-width: 2.5;
  stroke-linecap: butt;
  stroke-dasharray: 327;
  stroke-dashoffset: 327;
  transition: stroke-dashoffset 1s var(--ease);
}

.gauge__center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
}

.gauge__pct {
  font-size: 25px;
  font-weight: 500;
  letter-spacing: -0.04em;
}

.gauge__pct i {
  font-style: normal;
  font-size: 12px;
  margin-left: 1px;
  color: var(--ink-3);
}

.gauge__of {
  font-family: var(--mono);
  font-size: 8.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ink-4);
}

.nutrition__readout .big {
  margin: 4px 0 6px;
}

.nutrition__chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.nutrition__meters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px 24px;
  padding: 20px 22px;
  margin-top: 8px;
}

.nutrition__foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 14px 22px 18px;
  border-top: 1px solid var(--line-soft);
  font-size: 12px;
}

/* ── 优先吃 ─────────────────────────── */
.priority {
  display: flex;
  flex-direction: column;
}

.priority__list {
  list-style: none;
  margin: 0;
  padding: 6px 0;
  flex: 1;
}

.priority__row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 22px;
  transition: background 0.15s var(--ease);
}

.priority__row:hover {
  background: rgba(28, 26, 21, 0.028);
}

.priority__thumb {
  width: 34px;
  height: 34px;
  flex: none;
  overflow: hidden;
  background: var(--paper-deep);
  border: 1px solid var(--line-soft);
}

.priority__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.priority__ph {
  display: grid;
  place-items: center;
  height: 100%;
  font-family: var(--serif);
  font-size: 13px;
  color: var(--ink-3);
}

.priority__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.priority__name {
  font-size: 13.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.priority__name em {
  font-style: normal;
  font-size: 11px;
  margin-left: 4px;
}

.priority__meta {
  font-size: 11.5px;
}

.priority__days {
  font-size: 11.5px;
  color: var(--ink-3);
  font-family: var(--mono);
  white-space: nowrap;
}

.priority__days.is-soon {
  color: var(--amber);
}

.priority__days.is-expired {
  color: var(--clay);
}

.priority__foot {
  margin-top: auto;
  padding: 14px 22px 18px;
  border-top: 1px solid var(--line-soft);
}

.recipe-hint p {
  font-size: 12.5px;
  color: var(--ink-2);
  margin-top: 5px;
  line-height: 1.7;
}

.recipe-hint .label {
  font-size: 9.5px;
}

/* ── 浪费摘要 ─────────────────────────── */
.waste-mini__body {
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.waste-mini__bar {
  height: 2px;
  background: rgba(28, 26, 21, 0.08);
  margin: 16px 0 4px;
}

.waste-mini__bar span {
  display: block;
  height: 100%;
  background: var(--clay);
  transition: width 0.8s var(--ease);
}

.waste-mini__note {
  font-size: 11.5px;
  line-height: 1.7;
}

/* ── 检验单 ─────────────────────────── */
.slip__body {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 22px;
  padding: 22px;
}

.slip__image {
  position: relative;
  aspect-ratio: 1;
  overflow: hidden;
  background: var(--paper-deep);
}

.slip__image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.slip__image-ph {
  display: grid;
  place-items: center;
  height: 100%;
  color: var(--ink-4);
  font-size: 12px;
}

.slip__stamp {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 3px 7px;
  background: rgba(246, 243, 236, 0.92);
  font-size: 11px;
  letter-spacing: 0.06em;
  border: 1px solid rgba(28, 26, 21, 0.16);
  color: var(--ink);
}

.slip__title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.slip__title h3 {
  font-size: 20px;
  margin-right: 2px;
}

.slip__facts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin: 18px 0 0;
  padding: 14px 0;
  border-top: 1px solid var(--line-soft);
  border-bottom: 1px solid var(--line-soft);
}

.slip__facts dt {
  font-size: 9.5px;
}

.slip__facts dd {
  margin: 4px 0 0;
  font-size: 16px;
}

.slip__facts dd small {
  font-size: 10px;
  color: var(--ink-4);
  margin-left: 2px;
}

.slip__advice {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}

.slip__advice p {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.7;
}

.slip__advice .label {
  display: inline-block;
  width: 34px;
  font-size: 9.5px;
  color: var(--ink-4);
}

/* ── 最近记录 ─────────────────────────── */
.recent__list {
  list-style: none;
  margin: 0;
  padding: 4px 0 8px;
}

.recent__row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 9px 22px;
  transition: background 0.15s var(--ease);
}

.recent__row:hover {
  background: rgba(28, 26, 21, 0.028);
}

.recent__thumb {
  width: 30px;
  height: 30px;
  overflow: hidden;
  flex: none;
  background: var(--paper-deep);
  border: 1px solid var(--line-soft);
}

.recent__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.recent__body {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.recent__name {
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recent__time {
  font-size: 10.5px;
}

@media (max-width: 1180px) {
  .grid-top {
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  }
  .waste-mini {
    grid-column: 1 / -1;
  }
  .waste-mini__body {
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    gap: 18px;
  }
  .waste-mini__bar {
    flex: 1;
    margin: 0;
    min-width: 120px;
  }
}

@media (max-width: 860px) {
  .grid-top,
  .grid-bottom {
    grid-template-columns: minmax(0, 1fr);
  }
  .slip__body {
    grid-template-columns: 120px minmax(0, 1fr);
    gap: 16px;
    padding: 16px;
  }
  .slip__facts {
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .nutrition__hero {
    gap: 18px;
    padding: 18px 16px 4px;
  }
  .nutrition__meters {
    padding: 16px;
    gap: 14px 18px;
  }
  .panel-head {
    padding: 16px 16px 12px;
  }
  .priority__row,
  .recent__row {
    padding-left: 16px;
    padding-right: 16px;
  }
  .priority__foot {
    padding: 12px 16px 16px;
  }
  .waste-mini__body {
    padding: 16px;
  }
  .big {
    font-size: 32px;
  }
}
</style>
