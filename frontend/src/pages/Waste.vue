<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../lib/api'
import { useUiStore } from '../stores/ui'
import { money } from '../lib/format'
import PageHead from '../components/PageHead.vue'
import EmptyBlock from '../components/EmptyBlock.vue'

const ui = useUiStore()

const period = ref('month')
const stats = ref(null)
const loading = ref(true)

const palWidth = 640
const palHeight = 236
const labelSpace = 22

const pareto = computed(() => {
  const rows = stats.value?.pareto || []
  if (!rows.length) return null
  const max = Math.max(...rows.map((r) => r.amount)) || 1
  const inner = palHeight - labelSpace - 28
  const bw = (palWidth - 8) / rows.length
  const barW = Math.min(bw * 0.6, 54)
  const bars = rows.map((r, i) => {
    const x = i * bw + bw / 2
    const h = (r.amount / max) * inner
    return { ...r, x, y: 28 + inner - h, h, barW, cx: x + barW / 2, px: x }
  })
  const linePoints = bars.map((b) => `${b.px + barW / 2},${28 + inner - (b.cumulative / 100) * inner}`).join(' ')
  const eightyY = 28 + inner - 0.8 * inner
  return { bars, linePoints, eightyY, inner, barW, bw }
})

const control = computed(() => {
  const c = stats.value?.control
  if (!c || !c.weeks.length) return null
  const w = 640
  const h = 200
  const padT = 22
  const padB = 30
  const max = Math.max(c.ucl || 0, ...c.weeks.map((k) => k.amount)) * 1.22 || 1
  const innerH = h - padT - padB
  const step = w / Math.max(c.weeks.length - 1, 1)
  const y = (v) => padT + innerH - (v / max) * innerH
  const pts = c.weeks.map((k, i) => ({ ...k, x: i * step, y: y(k.amount) }))
  return {
    w,
    h,
    pts,
    step,
    y,
    line: pts.map((p) => `${p.x},${p.y}`).join(' '),
    meanY: y(c.mean),
    uclY: y(c.ucl),
    lclY: y(c.lcl),
  }
})

const maxReason = computed(() => Math.max(...(stats.value?.reasons || []).map((r) => r.amount), 1))

async function load() {
  loading.value = true
  try {
    stats.value = await api.wasteStats(period.value)
  } catch (e) {
    ui.toast(e.message, 'bad')
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(period, load)

const savedPerYear = computed(() => {
  const monthly = stats.value?.total_amount || 0
  return Math.round(monthly * 12 * 0.25)
})
</script>

<template>
  <div class="waste">
    <PageHead
      index="05"
      en="SPC / Pareto"
      title="浪费账：哪类食材最容易白花钱"
      lede="把工业质量的帕累托与控制图挪到家庭厨房：先找出贡献 80% 浪费的少数品类，再用控制限判断“这周是不是异常”。"
    >
      <template #aside>
        <div class="segmented">
          <button :class="{ on: period === 'week' }" @click="period = 'week'">近 7 天</button>
          <button :class="{ on: period === 'month' }" @click="period = 'month'">近 30 天</button>
          <button :class="{ on: period === 'quarter' }" @click="period = 'quarter'">近 90 天</button>
        </div>
      </template>
    </PageHead>

    <div v-if="loading" class="loading">正在汇总丢弃记录…</div>

    <template v-else-if="stats">
      <div v-if="!stats.pareto.length">
        <EmptyBlock title="这段时间没有丢弃记录" hint="在食材库点「扔了」就会记一笔，这里才能算出你的浪费结构。" />
      </div>

      <template v-else>
        <!-- 关键指标 -->
        <div class="kpis">
          <div class="kpi">
            <span class="label">浪费金额</span>
            <span class="kpi__num num">¥{{ money(stats.total_amount) }}</span>
            <span class="kpi__note faint">{{ stats.total_count }} 次丢弃</span>
          </div>
          <div class="kpi">
            <span class="label">80% 线品类</span>
            <span class="kpi__num kpi__num--text">{{ stats.pareto_cut }}</span>
            <span class="kpi__note faint">先管住它</span>
          </div>
          <div class="kpi">
            <span class="label">失控周</span>
            <span class="kpi__num num">{{ stats.control.outliers }}<small> 周</small></span>
            <span class="kpi__note faint">超过 UCL {{ stats.control.ucl }}</span>
          </div>
          <div class="kpi">
            <span class="label">可回收空间</span>
            <span class="kpi__num num">¥{{ savedPerYear }}</span>
            <span class="kpi__note faint">按减少 25% 估算 / 年</span>
          </div>
        </div>

        <div class="chart-block panel">
          <div class="panel-head">
            <div>
              <h2>浪费帕累托图</h2>
              <p class="sub">柱 = 品类金额，折线 = 累计占比 · 虚线为 80%</p>
            </div>
            <span class="tag tag--plain">Pareto</span>
          </div>
          <div class="chart-block__body" v-if="pareto">
            <svg :viewBox="`0 0 ${palWidth} ${palHeight}`" class="pareto" preserveAspectRatio="xMidYMid meet">
              <!-- 80% 基准线 -->
              <line x1="0" :y1="pareto.eightyY" :x2="palWidth" :y2="pareto.eightyY" class="pareto__eighty" />
              <text x="4" :y="pareto.eightyY - 5" class="pareto__axis-label">80%</text>

              <!-- 柱 -->
              <g v-for="b in pareto.bars" :key="b.category">
                <rect
                  :x="b.x - pareto.barW / 2"
                  :y="b.y"
                  :width="pareto.barW"
                  :height="b.h"
                  :class="['pareto__bar', { 'pareto__bar--cut': b.category === stats.pareto_cut }]"
                />
                <text :x="b.x" :y="b.y - 6" class="pareto__val num">{{ money(b.amount) }}</text>
                <text :x="b.x" :y="palHeight - 6" class="pareto__cat">{{ b.category }}</text>
              </g>

              <!-- 累计线 -->
              <polyline :points="pareto.linePoints" class="pareto__line" />
              <circle
                v-for="b in pareto.bars"
                :key="`p-${b.category}`"
                :cx="b.px + pareto.barW / 2"
                :cy="28 + pareto.inner - (b.cumulative / 100) * pareto.inner"
                r="2.4"
                class="pareto__point"
              />
            </svg>
          </div>
          <div class="chart-block__foot">
            <span class="faint">读法：柱越高代表越费钱；累计折线到达 80% 之前的几个品类，是压降浪费最有效的切入点。</span>
          </div>
        </div>

        <div class="split">
          <!-- 控制图 -->
          <section class="panel">
            <div class="panel-head">
              <div>
                <h2>周浪费金额控制图</h2>
                <p class="sub">前 6 周建基线 · 后 4 周监控 · X 个体值</p>
              </div>
              <span class="tag" :class="stats.control.outliers ? 'tag--half' : 'tag--fresh'">
                {{ stats.control.outliers ? `${stats.control.outliers} 个失控点` : '过程受控' }}
              </span>
            </div>
            <div class="control__body" v-if="control">
              <svg :viewBox="`0 0 ${control.w} ${control.h}`" class="control" preserveAspectRatio="xMidYMid meet">
                <!-- 基线 / 监控分区 -->
                <rect
                  :x="0"
                  :y="0"
                  :width="control.pts[5].x + control.step / 2"
                  :height="control.h"
                  class="control__baseline"
                />
                <!-- 控制限 -->
                <line x1="0" :y1="control.uclY" :x2="control.w" :y2="control.uclY" class="control__limit control__limit--ucl" />
                <line x1="0" :y1="control.meanY" :x2="control.w" :y2="control.meanY" class="control__limit control__limit--mean" />
                <line x1="0" :y1="control.lclY" :x2="control.w" :y2="control.lclY" class="control__limit control__limit--lcl" />

                <text :x="control.w - 4" :y="control.uclY - 4" class="control__lbl" text-anchor="end">
                  UCL {{ stats.control.ucl }}
                </text>
                <text :x="control.w - 4" :y="control.meanY - 4" class="control__lbl" text-anchor="end">
                  CL {{ stats.control.mean }}
                </text>

                <polyline :points="control.line" class="control__line" />

                <g v-for="p in control.pts" :key="p.label">
                  <circle
                    :cx="p.x"
                    :cy="p.y"
                    r="2.6"
                    :class="['control__dot', { 'control__dot--signal': p.signal }]"
                  />
                  <text :x="p.x" :y="control.h - 8" class="control__x" text-anchor="middle">{{ p.label }}</text>
                </g>
              </svg>
              <div class="control__legend">
                <span><i class="lg lg--mean" />中心线</span>
                <span><i class="lg lg--limit" />±3σ 控制限</span>
                <span><i class="lg lg--sig" />判异点</span>
                <span class="num faint">σ = {{ stats.control.sigma }}</span>
              </div>
            </div>
          </section>

          <!-- 原因分布 -->
          <section class="panel reasons">
            <div class="panel-head">
              <div>
                <h2>丢弃原因</h2>
                <p class="sub">按金额</p>
              </div>
            </div>
            <ul class="reasons__list">
              <li v-for="r in stats.reasons" :key="r.reason">
                <span class="reasons__label">{{ r.reason }}</span>
                <span class="reasons__bar">
                  <span :style="{ width: `${(r.amount / maxReason) * 100}%` }" />
                </span>
                <span class="reasons__val num">¥{{ money(r.amount) }}</span>
                <span class="reasons__count faint num">{{ r.count }} 次</span>
              </li>
            </ul>
          </section>
        </div>

        <!-- 洞察 -->
        <section class="insights">
          <h2 class="insights__title">规则洞察 <span class="faint">· 写死规则，可复核</span></h2>
          <div class="insights__grid">
            <article v-for="(ins, i) in stats.insights" :key="i" class="insight" :class="`insight--${ins.type}`">
              <span class="insight__idx num">{{ String(i + 1).padStart(2, '0') }}</span>
              <h3>{{ ins.title }}</h3>
              <p>{{ ins.body }}</p>
            </article>
          </div>
        </section>

        <!-- 明细 -->
        <section class="panel detail">
          <div class="panel-head">
            <div>
              <h2>品类明细</h2>
              <p class="sub">按金额降序 · 含累计占比</p>
            </div>
          </div>
          <table class="ledger">
            <thead>
              <tr>
                <th>品类</th>
                <th class="r">次数</th>
                <th class="r">金额</th>
                <th class="r">占比</th>
                <th class="r">累计</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="b in stats.pareto" :key="b.category">
                <td>{{ b.category }}</td>
                <td class="r num">{{ b.count }}</td>
                <td class="r num">¥{{ money(b.amount) }}</td>
                <td class="r num">{{ b.share }}%</td>
                <td class="r num">{{ b.cumulative }}%</td>
                <td class="spark-cell">
                  <span class="spark"><span :style="{ width: `${b.cumulative}%` }" /></span>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </template>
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

/* ── KPI ─────────────────────────── */
.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  margin-bottom: 18px;
}

.kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 16px 20px 16px 0;
  border-right: 1px solid var(--line-soft);
}

.kpi:not(:first-child) {
  padding-left: 20px;
}

.kpi:last-child {
  border-right: 0;
}

.kpi__num {
  font-size: 26px;
  font-weight: 500;
  letter-spacing: -0.03em;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.kpi__num--text {
  font-family: var(--serif);
  font-size: 20px;
  letter-spacing: 0.06em;
}

.kpi__num small {
  font-size: 11px;
  color: var(--ink-4);
}

.kpi__note {
  font-size: 10.5px;
}

/* ── 帕累托 ─────────────────────────── */
.chart-block {
  margin-bottom: 18px;
}

.chart-block__body {
  padding: 14px 22px 4px;
}

.pareto {
  width: 100%;
  height: auto;
  display: block;
}

.pareto__eighty {
  stroke: var(--clay);
  stroke-width: 0.8;
  stroke-dasharray: 4 4;
  opacity: 0.55;
}

.pareto__axis-label {
  font-family: var(--mono);
  font-size: 8px;
  fill: var(--clay);
  opacity: 0.75;
}

.pareto__bar {
  fill: rgba(74, 90, 63, 0.72);
  transition: fill 0.2s var(--ease);
}

.pareto__bar--cut {
  fill: var(--moss);
}

.pareto__val {
  font-size: 8.5px;
  fill: var(--ink-3);
  text-anchor: middle;
}

.pareto__cat {
  font-size: 9.5px;
  fill: var(--ink-2);
  text-anchor: middle;
}

.pareto__line {
  fill: none;
  stroke: var(--clay);
  stroke-width: 1.2;
  stroke-linejoin: round;
}

.pareto__point {
  fill: var(--paper);
  stroke: var(--clay);
  stroke-width: 1;
}

.chart-block__foot {
  padding: 0 22px 16px;
  font-size: 11.5px;
  line-height: 1.7;
}

/* ── 分栏 ─────────────────────────── */
.split {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 18px;
  margin-bottom: 18px;
}

.control__body {
  padding: 12px 22px 14px;
}

.control {
  width: 100%;
  height: auto;
  display: block;
}

.control__baseline {
  fill: rgba(28, 26, 21, 0.028);
}

.control__limit--ucl,
.control__limit--lcl {
  stroke: rgba(143, 58, 43, 0.45);
  stroke-width: 0.8;
  stroke-dasharray: 4 3;
}

.control__limit--mean {
  stroke: rgba(28, 26, 21, 0.36);
  stroke-width: 0.8;
}

.control__lbl {
  font-family: var(--mono);
  font-size: 8px;
  fill: var(--ink-3);
}

.control__line {
  fill: none;
  stroke: var(--ink);
  stroke-width: 1.1;
  stroke-linejoin: round;
}

.control__dot {
  fill: var(--paper);
  stroke: var(--ink);
  stroke-width: 1;
}

.control__dot--signal {
  fill: var(--clay);
  stroke: var(--clay);
  r: 3.4;
}

.control__x {
  font-family: var(--mono);
  font-size: 8px;
  fill: var(--ink-4);
}

.control__legend {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  margin-top: 10px;
  font-size: 10.5px;
  color: var(--ink-3);
}

.control__legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.lg {
  width: 12px;
  height: 0;
  border-top: 1px solid;
  display: inline-block;
}

.lg--mean {
  border-color: rgba(28, 26, 21, 0.4);
}
.lg--limit {
  border-color: rgba(143, 58, 43, 0.5);
  border-top-style: dashed;
}
.lg--sig {
  border: 0;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--clay);
}

/* ── 原因 ─────────────────────────── */
.reasons__list {
  list-style: none;
  margin: 0;
  padding: 8px 22px 16px;
}

.reasons__list li {
  display: grid;
  grid-template-columns: 68px 1fr 52px 40px;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid var(--line-soft);
}

.reasons__list li:last-child {
  border-bottom: 0;
}

.reasons__label {
  font-size: 12.5px;
}

.reasons__bar {
  height: 4px;
  background: rgba(28, 26, 21, 0.07);
}

.reasons__bar span {
  display: block;
  height: 100%;
  background: var(--amber);
}

.reasons__val {
  text-align: right;
  font-size: 12px;
}

.reasons__count {
  text-align: right;
  font-size: 10px;
}

/* ── 洞察 ─────────────────────────── */
.insights {
  margin-bottom: 18px;
}

.insights__title {
  font-size: 15px;
  margin-bottom: 12px;
  font-weight: 500;
}

.insights__title span {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  font-weight: 400;
}

.insights__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.insight {
  border: 1px solid var(--line-soft);
  background: var(--surface);
  padding: 16px 18px 18px;
  border-radius: 2px;
  border-top: 2px solid var(--line);
}

.insight--warn {
  border-top-color: var(--amber);
}
.insight--alert {
  border-top-color: var(--clay);
}
.insight--neutral {
  border-top-color: var(--moss);
}

.insight__idx {
  font-size: 9.5px;
  color: var(--ink-4);
  letter-spacing: 0.1em;
}

.insight h3 {
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 500;
  margin: 8px 0 6px;
  line-height: 1.6;
}

.insight p {
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.8;
}

/* ── 明细表 ─────────────────────────── */
.detail .ledger {
  padding: 0 22px;
}

.detail .ledger th:first-child,
.detail .ledger td:first-child {
  padding-left: 22px;
}

.detail .ledger th:last-child,
.detail .ledger td:last-child {
  padding-right: 22px;
}

.r {
  text-align: right;
}

.spark-cell {
  width: 90px;
}

.spark {
  display: block;
  height: 3px;
  background: rgba(28, 26, 21, 0.07);
}

.spark span {
  display: block;
  height: 100%;
  background: var(--moss);
}

@media (max-width: 1000px) {
  .kpis {
    grid-template-columns: 1fr 1fr;
  }
  .kpi:nth-child(2) {
    border-right: 0;
  }
  .kpi:nth-child(1),
  .kpi:nth-child(2) {
    border-bottom: 1px solid var(--line-soft);
  }
  .kpi:nth-child(3) {
    padding-left: 0;
  }
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
  .insights__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .kpi__num {
    font-size: 21px;
  }
  .chart-block__body,
  .control__body {
    padding-left: 12px;
    padding-right: 12px;
  }
  .chart-block__foot {
    padding-left: 16px;
    padding-right: 16px;
  }
  .detail .ledger th:nth-child(5),
  .detail .ledger td:nth-child(5),
  .detail .ledger th:nth-child(6),
  .detail .ledger td:nth-child(6) {
    display: none;
  }
  .detail .ledger th:first-child,
  .detail .ledger td:first-child {
    padding-left: 16px;
  }

}
</style>
