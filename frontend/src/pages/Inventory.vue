<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../lib/api'
import { useUiStore } from '../stores/ui'
import { formatDate, money, relativeDays } from '../lib/format'
import PageHead from '../components/PageHead.vue'
import EmptyBlock from '../components/EmptyBlock.vue'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()

const items = ref([])
const meta = ref({ categories: [], ingredients: [], waste_reasons: [] })
const loading = ref(true)
const adding = ref(false)
const filter = ref('active')
const query = ref('')
const focused = ref(null)

const form = reactive({
  name: '',
  category: '肉类',
  quantity: 1,
  unit: '份',
  purchase_date: new Date().toISOString().slice(0, 10),
  shelf_life_days: 2,
  storage: '冷藏',
  image_url: '',
  freshness_level: '',
  source: 'manual',
})

const wasteDialog = ref(null)
const wasteForm = reactive({ reason: '过期忘记', amount: null, note: '' })

const knownNames = computed(() => new Set(meta.value.ingredients.map((i) => i.name)))

const filtered = computed(() => {
  const q = query.value.trim()
  return items.value.filter((i) => !q || i.name.includes(q) || i.category.includes(q))
})

const stats = computed(() => {
  const active = items.value.filter((i) => i.status === 'active')
  const expired = active.filter((i) => i.days_left < 0)
  const soon = active.filter((i) => i.days_left >= 0 && i.days_left <= 2)
  const value = active.reduce((sum, i) => sum + (i.price_ref || 0) * i.quantity, 0)
  return { total: active.length, soon: soon.length, expired: expired.length, value }
})

async function load() {
  loading.value = true
  try {
    const [list, m] = await Promise.all([api.inventory(filter.value), api.meta()])
    items.value = list
    meta.value = m
    if (route.query.focus) {
      focused.value = Number(route.query.focus)
      setTimeout(() => (focused.value = null), 2600)
    }
  } catch (e) {
    ui.toast(e.message, 'bad')
  } finally {
    loading.value = false
  }
}

onMounted(load)

function onNameChange() {
  const hit = meta.value.ingredients.find((i) => i.name === form.name)
  if (hit) {
    form.category = hit.category
    form.unit = hit.unit
    const cat = meta.value.categories.find((c) => c.name === hit.category)
    if (cat) {
      form.shelf_life_days = cat.shelf_life_days
      form.storage = cat.storage
    }
  }
}

function onCategoryChange() {
  const cat = meta.value.categories.find((c) => c.name === form.category)
  if (cat) {
    form.shelf_life_days = cat.shelf_life_days
    form.storage = cat.storage
  }
}

async function submit() {
  if (!form.name.trim()) {
    ui.toast('先写个食材名', 'warn')
    return
  }
  try {
    await api.addInventory({ ...form, name: form.name.trim(), quantity: Number(form.quantity) || 1 })
    ui.toast('已加入食材库', 'ok')
    adding.value = false
    form.name = ''
    form.quantity = 1
    form.image_url = ''
    form.freshness_level = ''
    await load()
  } catch (e) {
    ui.toast(e.message, 'bad')
  }
}

async function eat(item) {
  try {
    const payload = { quantity: item.quantity > 1 ? 1 : item.quantity }
    await api.consume(item.id, payload)
    ui.toast(`${item.name} 记一次消耗`, 'ok')
    await load()
  } catch (e) {
    ui.toast(e.message, 'bad')
  }
}

function openWaste(item) {
  wasteDialog.value = item
  wasteForm.reason = '过期忘记'
  wasteForm.amount = null
  wasteForm.note = ''
}

async function confirmWaste() {
  const item = wasteDialog.value
  if (!item) return
  try {
    const res = await api.wasteItem(item.id, {
      reason: wasteForm.reason,
      amount: wasteForm.amount === null || wasteForm.amount === '' ? undefined : Number(wasteForm.amount),
      note: wasteForm.note,
    })
    ui.toast(`已记录浪费 ¥${money(res.amount)}，分析页见`, 'warn')
    wasteDialog.value = null
    await load()
  } catch (e) {
    ui.toast(e.message, 'bad')
  }
}

async function remove(item) {
  if (!confirm(`从食材库移除「${item.name}」？这不会计入浪费统计。`)) return
  try {
    await api.removeInventory(item.id)
    await load()
  } catch (e) {
    ui.toast(e.message, 'bad')
  }
}

function urgencyLabel(item) {
  if (item.status !== 'active') return item.status === 'consumed' ? '已消耗' : '已丢弃'
  return relativeDays(item.days_left)
}
</script>

<template>
  <div class="inventory">
    <PageHead
      index="03"
      en="Larder / FIFO"
      title="食材库与临期"
      lede="先进先出是这个页面的全部规则：越靠上越该先吃。临期用赭石色标出，过期用陶土红，不靠颜色也能从文字读出状态。"
    >
      <template #aside>
        <div class="segmented">
          <button :class="{ on: filter === 'active' }" @click="filter = 'active'; load()">在库</button>
          <button :class="{ on: filter === 'consumed' }" @click="filter = 'consumed'; load()">已消耗</button>
          <button :class="{ on: filter === 'wasted' }" @click="filter = 'wasted'; load()">已丢弃</button>
        </div>
        <button class="btn btn--solid btn--sm" @click="adding = !adding">＋ 添加食材</button>
      </template>
    </PageHead>

    <div class="summary">
      <div class="summary__cell">
        <span class="label">在库</span>
        <span class="summary__num num">{{ stats.total }}<small> 件</small></span>
      </div>
      <div class="summary__cell">
        <span class="label">临期</span>
        <span class="summary__num num summary__num--amber">{{ stats.soon }}<small> 件</small></span>
      </div>
      <div class="summary__cell">
        <span class="label">已过期</span>
        <span class="summary__num num summary__num--clay">{{ stats.expired }}<small> 件</small></span>
      </div>
      <div class="summary__cell">
        <span class="label">在库估值</span>
        <span class="summary__num num">¥{{ money(stats.value) }}</span>
      </div>
      <div class="summary__search">
        <input v-model="query" class="input" type="search" placeholder="搜食材或品类" />
      </div>
    </div>

    <!-- 添加表单 -->
    <Transition name="expand">
      <section v-if="adding" class="add-panel panel">
        <div class="add-panel__head">
          <h2>添加一条库存</h2>
          <p class="faint small">选已收录的食材名会自动带出品类、默认保质期与存放方式</p>
        </div>
        <div class="add-panel__grid">
          <label class="field">
            <span>食材</span>
            <input v-model="form.name" class="input" list="known-names" placeholder="比如：猪五花肉" @change="onNameChange" />
            <datalist id="known-names">
              <option v-for="i in meta.ingredients" :key="i.name" :value="i.name" />
            </datalist>
          </label>
          <label class="field">
            <span>品类</span>
            <select v-model="form.category" class="select" @change="onCategoryChange">
              <option v-for="c in meta.categories" :key="c.name" :value="c.name">{{ c.name }}</option>
            </select>
          </label>
          <label class="field">
            <span>数量</span>
            <div class="qty">
              <input v-model.number="form.quantity" class="input" type="number" min="0.1" step="0.5" />
              <select v-model="form.unit" class="select qty__unit">
                <option v-for="u in ['份', '斤', '个', '根', '把', '盒', '枚', '条', '块']" :key="u" :value="u">{{ u }}</option>
              </select>
            </div>
          </label>
          <label class="field">
            <span>购买日期</span>
            <input v-model="form.purchase_date" class="input" type="date" />
          </label>
          <label class="field">
            <span>保质期<em>天</em></span>
            <input v-model.number="form.shelf_life_days" class="input" type="number" min="0" max="365" />
          </label>
          <label class="field">
            <span>存放</span>
            <select v-model="form.storage" class="select">
              <option v-for="s in ['冷藏', '冷冻', '常温']" :key="s" :value="s">{{ s }}</option>
            </select>
          </label>
        </div>
        <div class="add-panel__foot">
          <button class="btn" @click="adding = false">取消</button>
          <button class="btn btn--moss" @click="submit">加入食材库</button>
        </div>
      </section>
    </Transition>

    <!-- 列表 -->
    <section class="list panel">
      <div v-if="loading" class="list__loading">正在整理台账…</div>
      <table v-else-if="filtered.length" class="ledger list__table">
        <thead>
          <tr>
            <th class="col-item">食材</th>
            <th class="col-cat">品类</th>
            <th class="col-qty">数量</th>
            <th class="col-date">购买</th>
            <th class="col-left">状态</th>
            <th class="col-act"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in filtered"
            :key="item.id"
            :class="{
              'row--soon': item.status === 'active' && item.days_left <= 2 && item.days_left >= 0,
              'row--expired': item.status === 'active' && item.days_left < 0,
              'row--focus': focused === item.id,
            }"
          >
            <td class="col-item">
              <div class="itemcell">
                <span class="itemcell__thumb">
                  <img v-if="item.image_url" :src="item.image_url" :alt="item.name" loading="lazy" />
                  <span v-else class="itemcell__ph">{{ item.name.slice(0, 1) }}</span>
                </span>
                <span class="itemcell__text">
                  <span class="itemcell__name">
                    {{ item.name }}
                    <em v-if="item.part">{{ item.part }}</em>
                  </span>
                  <span class="itemcell__meta faint">
                    <template v-if="item.freshness_level">检测：{{ item.freshness_level }} · </template>
                    {{ item.storage }} · {{ item.source === 'detect' ? '来自检测' : '手动添加' }}
                  </span>
                </span>
              </div>
            </td>
            <td class="col-cat muted">{{ item.category }}</td>
            <td class="col-qty num">{{ item.quantity }}{{ item.unit }}</td>
            <td class="col-date num faint">{{ formatDate(item.purchase_date) }}</td>
            <td class="col-left">
              <span
                class="status"
                :class="{
                  'status--ok': item.status === 'active' && item.days_left > 2,
                  'status--soon': item.status === 'active' && item.days_left <= 2 && item.days_left >= 0,
                  'status--expired': item.status === 'active' && item.days_left < 0,
                  'status--gone': item.status !== 'active',
                }"
              >
                <i class="status__dot" />
                {{ urgencyLabel(item) }}
              </span>
            </td>
            <td class="col-act">
              <div v-if="item.status === 'active'" class="rowacts">
                <button class="btn btn--ghost btn--sm" @click="eat(item)">吃了</button>
                <button class="btn btn--ghost btn--sm rowacts__waste" @click="openWaste(item)">扔了</button>
              </div>
              <button v-else class="btn btn--ghost btn--sm" @click="remove(item)">移除</button>
            </td>
          </tr>
        </tbody>
      </table>

      <EmptyBlock
        v-else
        :title="filter === 'active' ? '食材库是空的' : '这里还没有记录'"
        :hint="filter === 'active' ? '从检测结果页点「放入食材库」，或者点右上角手动添加。' : '切换筛选看看其他状态。'"
      >
        <button v-if="filter === 'active'" class="btn btn--sm" @click="router.push('/detect')">去拍一张</button>
      </EmptyBlock>
    </section>

    <!-- 丢弃对话框 -->
    <Transition name="fade">
      <div v-if="wasteDialog" class="modal-wrap" @click.self="wasteDialog = null">
        <div class="modal">
          <header class="modal__head">
            <div>
              <h2>记录一次浪费</h2>
              <p class="faint small">这笔会进入浪费分析，用来找出“哪类食材最容易买多”</p>
            </div>
            <button class="btn btn--ghost btn--sm" @click="wasteDialog = null">✕</button>
          </header>
          <div class="modal__body">
            <p class="modal__item">{{ wasteDialog.name }} · {{ wasteDialog.quantity }}{{ wasteDialog.unit }}</p>

            <div class="field">
              <span>原因</span>
              <div class="chips">
                <button
                  v-for="r in ['变质', '买多吃不完', '过期忘记', '不愿吃']"
                  :key="r"
                  class="chip"
                  :class="{ on: wasteForm.reason === r }"
                  @click="wasteForm.reason = r"
                >
                  {{ r }}
                </button>
              </div>
            </div>

            <label class="field">
              <span>估算金额<em>留空则按参考价估算</em></span>
              <input v-model="wasteForm.amount" class="input" type="number" min="0" step="0.5" placeholder="元" />
            </label>

            <label class="field">
              <span>备注<em>可留空</em></span>
              <input v-model="wasteForm.note" class="input" type="text" maxlength="60" placeholder="比如：超市促销买了两盒" />
            </label>
          </div>
          <footer class="modal__foot">
            <button class="btn" @click="wasteDialog = null">取消</button>
            <button class="btn btn--solid" @click="confirmWaste">确认丢弃</button>
          </footer>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped lang="scss">
.small {
  font-size: 12px;
  line-height: 1.7;
}

/* ── 概览条 ─────────────────────────── */
.summary {
  display: flex;
  align-items: stretch;
  gap: 0;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  margin-bottom: 20px;
}

.summary__cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 14px 22px 14px 0;
  margin-right: 22px;
  border-right: 1px solid var(--line-soft);
}

.summary__num {
  font-size: 23px;
  font-weight: 500;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.summary__num small {
  font-size: 11px;
  color: var(--ink-4);
  margin-left: 1px;
  letter-spacing: 0;
}

.summary__num--amber {
  color: var(--amber);
}
.summary__num--clay {
  color: var(--clay);
}

.summary__search {
  margin-left: auto;
  display: flex;
  align-items: center;
  padding-left: 22px;
}

.summary__search .input {
  width: 200px;
  height: 36px;
}

/* ── 添加面板 ─────────────────────────── */
.add-panel {
  margin-bottom: 18px;
  overflow: hidden;
}

.add-panel__head {
  padding: 18px 22px 0;
}

.add-panel__head h2 {
  font-size: 16px;
}

.add-panel__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  padding: 18px 22px;
}

.add-panel__foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 0 22px 20px;
}

.qty {
  display: flex;
  gap: 6px;
}

.qty .input {
  flex: 1;
}

.qty__unit {
  width: 76px;
  flex: none;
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

/* ── 列表面 ─────────────────────────── */
.list {
  overflow: hidden;
}

.list__loading {
  padding: 46px;
  text-align: center;
  color: var(--ink-4);
  font-size: 13px;
}

.list__table {
  table-layout: fixed;
}

.list__table th {
  padding-top: 16px;
}

.col-item {
  width: 34%;
}
.col-cat {
  width: 11%;
}
.col-qty {
  width: 10%;
}
.col-date {
  width: 13%;
}
.col-left {
  width: 20%;
}
.col-act {
  width: 12%;
  text-align: right;
}

.itemcell {
  display: flex;
  align-items: center;
  gap: 11px;
}

.itemcell__thumb {
  width: 38px;
  height: 38px;
  flex: none;
  overflow: hidden;
  background: var(--paper-deep);
  border: 1px solid var(--line-soft);
}

.itemcell__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.itemcell__ph {
  display: grid;
  place-items: center;
  height: 100%;
  font-family: var(--serif);
  font-size: 14px;
  color: var(--ink-3);
}

.itemcell__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.itemcell__name {
  font-size: 13.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.itemcell__name em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--ink-3);
  border: 1px solid var(--line);
  padding: 0 4px;
  margin-left: 5px;
  vertical-align: 1px;
}

.itemcell__meta {
  font-size: 10.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-family: var(--mono);
  letter-spacing: 0.02em;
}

.status__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
}

.status--ok {
  color: var(--ink-3);
}
.status--soon {
  color: var(--amber);
}
.status--expired {
  color: var(--clay);
}
.status--gone {
  color: var(--ink-4);
}

.row--soon {
  background: rgba(154, 98, 36, 0.035);
}

.row--expired {
  background: rgba(143, 58, 43, 0.045);
}

.row--focus {
  animation: focusflash 2.4s var(--ease);
}

@keyframes focusflash {
  0% {
    background: rgba(74, 90, 63, 0.14);
  }
  100% {
    background: transparent;
  }
}

.rowacts {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
}

.rowacts__waste {
  color: var(--clay);
}

.rowacts__waste:hover {
  background: rgba(143, 58, 43, 0.07);
}

/* ── 弹窗 ─────────────────────────── */
.modal-wrap {
  position: fixed;
  inset: 0;
  z-index: 85;
  background: rgba(24, 22, 18, 0.4);
  backdrop-filter: blur(2px);
  display: grid;
  place-items: center;
  padding: 20px;
}

.modal {
  width: min(440px, 100%);
  background: var(--paper);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-lift);
  border-radius: 2px;
}

.modal__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 20px 22px 14px;
  border-bottom: 1px solid var(--line-soft);
}

.modal__head h2 {
  font-size: 18px;
}

.modal__body {
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.modal__item {
  font-family: var(--serif);
  font-size: 14px;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--line);
}

.chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.chip {
  height: 30px;
  padding: 0 11px;
  border: 1px solid var(--line);
  font-size: 12.5px;
  color: var(--ink-2);
  border-radius: 2px;
  transition: all 0.15s var(--ease);
}

.chip:hover {
  border-color: rgba(28, 26, 21, 0.3);
}

.chip.on {
  background: var(--ink);
  color: var(--paper);
  border-color: var(--ink);
}

.modal__foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 0 22px 20px;
}

@media (max-width: 980px) {
  .summary {
    flex-wrap: wrap;
    gap: 0;
  }
  .summary__cell {
    padding: 10px 14px 10px 0;
    margin-right: 14px;
  }
  .summary__num {
    font-size: 19px;
  }
  .summary__search {
    width: 100%;
    padding: 10px 0 12px;
    margin-left: 0;
  }
  .summary__search .input {
    width: 100%;
  }
  .add-panel__grid {
    grid-template-columns: 1fr 1fr;
    padding: 14px 16px;
  }
  .add-panel__head,
  .add-panel__foot {
    padding-left: 16px;
    padding-right: 16px;
  }
  .list__table th:nth-child(2),
  .list__table td:nth-child(2),
  .list__table th:nth-child(4),
  .list__table td:nth-child(4) {
    display: none;
  }
  .col-item {
    width: 42%;
  }
  .col-qty {
    width: 14%;
  }
  .col-left {
    width: 24%;
  }
  .col-act {
    width: 20%;
  }
  .ledger td,
  .ledger th {
    padding-left: 8px;
    padding-right: 8px;
  }
  .itemcell__thumb {
    width: 32px;
    height: 32px;
  }
  .rowacts .btn {
    padding: 0 6px;
  }
}
</style>
