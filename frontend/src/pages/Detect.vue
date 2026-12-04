<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../lib/api'
import { useUiStore } from '../stores/ui'
import { formatDate, levelClass, money } from '../lib/format'
import PageHead from '../components/PageHead.vue'
import FreshTag from '../components/FreshTag.vue'
import EmptyBlock from '../components/EmptyBlock.vue'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()

const meta = ref({ samples: [], ingredients: [], categories: [] })
const history = ref([])
const result = ref(null)
const detailOpen = ref(false)
const busy = ref(false)
const dragging = ref(false)
const error = ref('')
const fileInput = ref(null)
const previewUrl = ref('')
const selectedHint = ref('')

const needsReview = computed(() => result.value && (result.value.confidence < 0.6 || result.value.needs_review))

const manual = ref({ ingredient: '', part: '', freshness_level: '新鲜' })
const manualBusy = ref(false)
const manualOpen = ref(false)

const defects = computed(() => result.value?.defects || [])

const historyCount = computed(() => history.value.length)

onMounted(async () => {
  try {
    const [m, h] = await Promise.all([api.meta(), api.detectHistory(18)])
    meta.value = m
    history.value = h
  } catch (e) {
    error.value = e.message
  }
  if (route.query.record) {
    openRecord(Number(route.query.record))
  }
})

watch(detailOpen, (open) => {
  document.body.style.overflow = open ? 'hidden' : ''
})

watch(
  () => route.query.record,
  (val) => {
    if (val) openRecord(Number(val))
  }
)

async function openRecord(id) {
  try {
    const rec = await api.detectDetail(id)
    result.value = rec
    previewUrl.value = rec.image_url
    manual.value = { ingredient: rec.ingredient, part: rec.part || '', freshness_level: rec.freshness_level }
    detailOpen.value = true
  } catch (e) {
    ui.toast(e.message, 'bad')
  }
}

function pickFile() {
  fileInput.value?.click()
}

function onFile(e) {
  const file = e.target.files?.[0]
  if (file) upload(file)
  e.target.value = ''
}

function onDrop(e) {
  dragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) upload(file)
}

function useSample(sample) {
  selectedHint.value = sample.hint || ''
  fetchSampleAsFile(sample)
}

async function fetchSampleAsFile(sample) {
  try {
    const res = await fetch(sample.url)
    const blob = await res.blob()
    const file = new File([blob], `${sample.name}.jpg`, { type: blob.type || 'image/jpeg' })
    upload(file, sample.hint)
  } catch {
    ui.toast('样张加载失败，请直接上传照片', 'bad')
  }
}

/* 人因工程：上传前压到长边 1024，既省流量也让接口稳定，与将来真实模型输入规格一致 */
async function compress(file, maxEdge = 1024) {
  if (!file.type.startsWith('image/')) return file
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return file
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size < 1.2 * 1024 * 1024) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => resolve(blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file),
      'image/jpeg',
      0.88
    )
  })
}

async function upload(file, hint = '') {
  if (busy.value) return
  error.value = ''
  busy.value = true
  detailOpen.value = true
  previewUrl.value = URL.createObjectURL(file)
  result.value = null
  try {
    const payload = await compress(file)
    const data = await api.detect(payload, hint || selectedHint.value)
    result.value = data
    previewUrl.value = data.image_url
    manual.value = { ingredient: data.ingredient, part: data.part || '', freshness_level: data.freshness_level }
    selectedHint.value = ''
    history.value = await api.detectHistory(18)
    ui.toast(`${data.ingredient} · ${data.freshness_level}`, data.freshness_level === '不新鲜' ? 'warn' : 'ok')
  } catch (e) {
    error.value = e.message
    detailOpen.value = false
  } finally {
    busy.value = false
  }
}

async function applyManual() {
  if (!result.value) return
  manualBusy.value = true
  try {
    const updated = await api.detectManual({
      ingredient: manual.value.ingredient,
      part: manual.value.part,
      freshness_level: manual.value.freshness_level,
      record_id: result.value.record_id,
    })
    result.value = { ...result.value, ...updated, image_url: result.value.image_url }
    history.value = await api.detectHistory(18)
    ui.toast('已按你选择的食材重新生成建议', 'ok')
  } catch (e) {
    ui.toast(e.message, 'bad')
  } finally {
    manualBusy.value = false
  }
}

async function addToInventory() {
  if (!result.value) return
  try {
    await api.addInventory({
      name: result.value.ingredient,
      category: result.value.category,
      part: result.value.part || '',
      quantity: 1,
      unit: '份',
      shelf_life_days: result.value.shelf_life_days || 2,
      storage: result.value.storage || '冷藏',
      image_url: result.value.image_url,
      freshness_level: result.value.freshness_level,
      source: 'detect',
    })
    ui.toast('已放入食材库，临期会提醒你', 'ok')
    router.push('/inventory')
  } catch (e) {
    ui.toast(e.message, 'bad')
  }
}

function closeDetail() {
  detailOpen.value = false
  manualOpen.value = false
  result.value = null
  previewUrl.value = ''
  if (route.query.record) router.replace({ path: '/detect' })
}

const COOKING_HINTS = {
  猪五花肉: '五花肉适合红烧或回锅；想减脂可换里脊，同样逆纹切。',
  猪里脊: '里脊逆纹切片，抓一点淀粉和蛋清，滑炒更嫩。',
  鸡胸肉: '鸡胸顺着纹理片成 1.5cm 厚，低温煎能保住水分。',
  番茄: '番茄划十字焯水去皮，炒出沙再放蛋，汤汁更浓。',
  小白菜: '菜梗和菜叶分开下锅，先梗后叶，口感不塌。',
}

const currentHint = computed(() => (result.value ? COOKING_HINTS[result.value.ingredient] || '' : ''))
</script>

<template>
  <div class="detect">
    <PageHead
      index="02"
      en="Market Radar"
      title="拍一下，先问新不新鲜"
      lede="在超市货架前或厨房案板上拍一张。系统会给出食材、部位、鲜度等级与处理建议；判断不确定时，你可以直接纠正它。"
    >
      <template #aside>
        <span class="tag tag--plain">
          <span class="mono">检测记录 {{ historyCount }}</span>
        </span>
        <span class="tag tag--half">Mock 推理 · 待接模型</span>
      </template>
    </PageHead>

    <div v-if="error" class="error-note">
      <p>{{ error }}</p>
      <button class="btn btn--sm" @click="error = ''">知道了</button>
    </div>

    <div class="detect__grid">
      <!-- 上传区 -->
      <section
        class="dropzone"
        :class="{ 'dropzone--drag': dragging, 'dropzone--busy': busy }"
        @click="pickFile"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
        role="button"
        tabindex="0"
        @keydown.enter="pickFile"
        @keydown.space.prevent="pickFile"
        aria-label="上传食材照片"
      >
        <input ref="fileInput" type="file" accept="image/*" hidden @change="onFile" />

        <div v-if="busy" class="dropzone__busy">
          <div class="scan">
            <span class="scan__line" />
            <span class="scan__corner tl" />
            <span class="scan__corner tr" />
            <span class="scan__corner bl" />
            <span class="scan__corner br" />
          </div>
          <p class="dropzone__title">正在读图…</p>
          <p class="dropzone__hint">压缩 → 识别 → 生成建议，通常不到 2 秒</p>
        </div>

        <template v-else>
          <span class="dropzone__index num">01</span>
          <div class="dropzone__icon" aria-hidden="true">
            <svg viewBox="0 0 40 40" width="40" height="40">
              <rect x="3.5" y="8.5" width="33" height="25" rx="1" fill="none" stroke="currentColor" stroke-width="1" />
              <circle cx="20" cy="21" r="7" fill="none" stroke="currentColor" stroke-width="1" />
              <circle cx="20" cy="21" r="3.2" fill="none" stroke="currentColor" stroke-width="1" />
              <path d="M14 8.5l2-4h8l2 4" fill="none" stroke="currentColor" stroke-width="1" />
            </svg>
          </div>
          <p class="dropzone__title">把照片拖进来，或点击选择</p>
          <p class="dropzone__hint">建议用自然光、距离 20–30 cm；一张只放一种食材，识别更准</p>
          <div class="dropzone__conds">
            <span>光线下拍摄</span>
            <span>避开包装反光</span>
            <span>长边自动压到 1024px</span>
          </div>
        </template>
      </section>

      <!-- 样张 -->
      <section class="samples">
        <div class="samples__head">
          <h2>手边没有菜？</h2>
          <p class="muted">用样张走一遍完整流程</p>
        </div>
        <div class="samples__grid">
          <button v-for="s in meta.samples" :key="s.url" class="sample" @click="useSample(s)" :disabled="busy">
            <span class="sample__img"><img :src="s.url" :alt="s.name" loading="lazy" /></span>
            <span class="sample__name">{{ s.name }}</span>
            <span class="sample__go">用这张 →</span>
          </button>
        </div>

        <div class="tip-card">
          <p class="label">拍摄建议 · 提高准确率</p>
          <ul>
            <li>生鲜放在案板上拍，背景越简单越好</li>
            <li>肉类看颜色与光泽，叶菜看叶缘与切口</li>
            <li>拍包装时把生产日期一并拍进去</li>
          </ul>
        </div>
      </section>
    </div>

    <!-- 结果抽屉 -->
    <Transition name="drawer">
      <div v-if="detailOpen" class="detail-wrap" @click.self="closeDetail">
        <aside class="detail" aria-live="polite">
          <header class="detail__bar">
            <div class="detail__bar-left">
              <span class="label">检测单</span>
              <span v-if="result" class="num detail__no">No. {{ String(result.record_id).padStart(4, '0') }}</span>
            </div>
            <button class="btn btn--ghost btn--sm" @click="closeDetail">关闭 ✕</button>
          </header>

          <div v-if="busy" class="detail__loading">
            <div class="detail__img"><img :src="previewUrl" alt="" /></div>
            <div class="loadbar"><span /></div>
            <p class="muted small">正在分析颜色、纹理与表面缺陷…</p>
          </div>

          <template v-else-if="result">
            <div class="detail__img">
              <img v-if="previewUrl" :src="previewUrl" :alt="result.ingredient" />
              <div class="detail__img-meta">
                <span class="num">{{ formatDate(result.created_at || new Date(), true) }}</span>
                <span class="num">置信度 {{ Math.round(result.confidence * 100) }}%</span>
              </div>
            </div>

            <div class="detail__body">
              <div class="detail__verdict">
                <div>
                  <div class="detail__name">
                    <h2>{{ result.ingredient }}</h2>
                    <span v-if="result.part" class="tag tag--plain">{{ result.part }}</span>
                  </div>
                  <p class="muted small">{{ result.category }}<span v-if="result.storage"> · {{ result.storage }}存放</span></p>
                </div>
                <div class="verdict" :class="`verdict--${levelClass(result.freshness_level)}`">
                  <span class="verdict__score num">{{ result.freshness_score }}</span>
                  <span class="verdict__level">{{ result.freshness_level }}</span>
                </div>
              </div>

              <div v-if="needsReview || manualOpen" class="review">
                <p class="review__title">{{ needsReview ? '识别不太确定' : '手动纠正' }}</p>
                <p class="review__body">
                  {{
                    needsReview
                      ? '置信度低于 60%。请选一个最接近的食材，系统会按你的选择重新生成建议——这比硬猜更有用。'
                      : '如果识别错了，直接在这里改。改完后的建议会写入同一条检验记录。'
                  }}
                </p>
                <div class="review__form">
                  <select v-model="manual.ingredient" class="select">
                    <option v-for="i in meta.ingredients" :key="i.name" :value="i.name">
                      {{ i.name }}<template v-if="i.part"> · {{ i.part }}</template>
                    </option>
                  </select>
                  <select v-model="manual.part" class="select review__part">
                    <option value="">部位未知</option>
                    <option v-for="p in ['五花', '里脊', '前腿', '后腿', '胸肉', '腿肉']" :key="p" :value="p">{{ p }}</option>
                  </select>
                  <select v-model="manual.freshness_level" class="select review__fresh">
                    <option v-for="l in ['新鲜', '半新鲜', '不新鲜']" :key="l" :value="l">{{ l }}</option>
                  </select>
                  <button class="btn btn--sm" :disabled="manualBusy" @click="applyManual">
                    {{ manualBusy ? '生成中…' : '按这个重算' }}
                  </button>
                </div>
              </div>

              <button v-if="!needsReview && !manualOpen" class="manual-link" @click="manualOpen = true">
                识别不准？手动指定食材 →
              </button>

              <div class="detail__section">
                <h3 class="detail__h3">检验明细</h3>
                <dl class="facts">
                  <div>
                    <dt class="label">保存期限</dt>
                    <dd class="num">{{ result.shelf_life_days ?? '—' }} 天</dd>
                  </div>
                  <div>
                    <dt class="label">参考价</dt>
                    <dd class="num">{{ result.price_ref ? '¥' + money(result.price_ref) + '/份' : '—' }}</dd>
                  </div>
                  <div>
                    <dt class="label">推理引擎</dt>
                    <dd class="num">{{ result.engine }}</dd>
                  </div>
                  <div>
                    <dt class="label">部位</dt>
                    <dd>{{ result.part || '不适用' }}</dd>
                  </div>
                </dl>
              </div>

              <div class="detail__section" v-if="defects.length">
                <h3 class="detail__h3">缺陷项 <span class="faint num">{{ defects.length }}</span></h3>
                <ul class="defects">
                  <li v-for="(d, i) in defects" :key="i">
                    <span class="defects__sev" :class="`defects__sev--${d.severity === '高' ? 'high' : d.severity === '中' ? 'mid' : 'low'}`" />
                    <span>{{ d.label }}</span>
                    <span class="faint num">{{ d.severity }}风险</span>
                  </li>
                </ul>
              </div>
              <div v-else class="detail__section">
                <h3 class="detail__h3">缺陷项</h3>
                <p class="muted small">未检测到明显缺陷。仍建议按储存建议尽快处理。</p>
              </div>

              <div class="detail__section">
                <h3 class="detail__h3">建议</h3>
                <div class="advice">
                  <div>
                    <span class="label">储存</span>
                    <p>{{ result.storage_advice || '—' }}</p>
                  </div>
                  <div>
                    <span class="label">风险</span>
                    <p>{{ result.risk_tips || '—' }}</p>
                  </div>
                  <div>
                    <span class="label">做法</span>
                    <p>{{ result.cooking_advice || '—' }}</p>
                  </div>
                </div>
              </div>

              <p v-if="currentHint" class="detail__aside">{{ currentHint }}</p>
            </div>

            <footer class="detail__foot">
              <div class="detail__foot-hint">
                <span class="label">下一步</span>
                <span class="faint">切法 / 菜谱模块在第二阶段接入</span>
              </div>
              <div class="detail__actions">
                <button class="btn btn--sm" disabled>怎么切</button>
                <button class="btn btn--sm" disabled>能做什么</button>
                <button class="btn btn--moss btn--sm" @click="addToInventory">放入食材库</button>
              </div>
            </footer>
          </template>
        </aside>
      </div>
    </Transition>

    <!-- 历史 -->
    <section class="history">
      <div class="history__head">
        <div>
          <h2>检验台账</h2>
          <p class="muted small">同一食材多拍几次，能看出它的变化趋势</p>
        </div>
      </div>

      <div v-if="history.length" class="history__grid">
        <button v-for="rec in history" :key="rec.record_id" class="hcard" @click="openRecord(rec.record_id)">
          <span class="hcard__img">
            <img v-if="rec.image_url" :src="rec.image_url" :alt="rec.ingredient" loading="lazy" />
            <span v-else class="hcard__ph">无图</span>
            <span class="hcard__stamp" :class="`hcard__stamp--${levelClass(rec.freshness_level)}`">
              {{ rec.freshness_level }}
            </span>
          </span>
          <span class="hcard__body">
            <span class="hcard__name">{{ rec.ingredient }}</span>
            <span class="hcard__meta faint num">
              {{ formatDate(rec.created_at) }} · {{ rec.freshness_score }} 分
            </span>
          </span>
        </button>
      </div>
      <EmptyBlock v-else title="台账还没有条目" hint="拍下第一张食材照片，记录会按时间排列在这里。">
        <button class="btn btn--sm" @click="pickFile">选择照片</button>
      </EmptyBlock>
    </section>
  </div>
</template>

<style scoped lang="scss">
.detect {
  padding-bottom: 20px;
}

.mono {
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.04em;
}

.small {
  font-size: 12.5px;
  line-height: 1.7;
}

.error-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 16px;
  border: 1px solid var(--clay);
  background: var(--clay-soft);
  color: var(--clay);
  font-size: 13px;
  margin-bottom: 18px;
  border-radius: 2px;
}

/* ── 上传区 ─────────────────────────── */
.detect__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 18px;
}

.dropzone {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 380px;
  padding: 44px 32px;
  border: 1px dashed rgba(28, 26, 21, 0.24);
  background: linear-gradient(180deg, rgba(251, 249, 244, 0.7), rgba(239, 234, 224, 0.34));
  cursor: pointer;
  transition: border-color 0.2s var(--ease), background 0.2s var(--ease), transform 0.2s var(--ease);
  border-radius: 3px;
  text-align: center;
}

.dropzone:hover,
.dropzone--drag {
  border-color: var(--moss);
  background: rgba(74, 90, 63, 0.05);
}

.dropzone--drag {
  transform: scale(1.004);
}

.dropzone--busy {
  cursor: progress;
  border-style: solid;
  border-color: var(--line);
}

.dropzone__index {
  position: absolute;
  top: 16px;
  left: 18px;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.1em;
}

.dropzone__icon {
  color: var(--ink-3);
  margin-bottom: 6px;
}

.dropzone__title {
  font-family: var(--serif);
  font-size: 17px;
  color: var(--ink);
  letter-spacing: 0.02em;
}

.dropzone__hint {
  font-size: 12.5px;
  color: var(--ink-3);
  max-width: 34ch;
  line-height: 1.75;
}

.dropzone__conds {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--line-soft);
  width: 100%;
  max-width: 560px;
}

.dropzone__conds span {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.05em;
  color: var(--ink-4);
}

.dropzone__busy {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.scan {
  position: relative;
  width: 96px;
  height: 96px;
  margin-bottom: 10px;
}

.scan__line {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--moss);
  animation: scanline 1.6s ease-in-out infinite;
  box-shadow: 0 0 12px rgba(74, 90, 63, 0.6);
}

@keyframes scanline {
  0%,
  100% {
    top: 8%;
    opacity: 0.3;
  }
  50% {
    top: 92%;
    opacity: 1;
  }
}

.scan__corner {
  position: absolute;
  width: 14px;
  height: 14px;
  border: 1px solid var(--ink-3);
}

.scan__corner.tl {
  left: 0;
  top: 0;
  border-right: 0;
  border-bottom: 0;
}
.scan__corner.tr {
  right: 0;
  top: 0;
  border-left: 0;
  border-bottom: 0;
}
.scan__corner.bl {
  left: 0;
  bottom: 0;
  border-right: 0;
  border-top: 0;
}
.scan__corner.br {
  right: 0;
  bottom: 0;
  border-left: 0;
  border-top: 0;
}

/* ── 样张 ─────────────────────────── */
.samples {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.samples__head h2 {
  font-size: 16px;
}

.samples__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.sample {
  position: relative;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  background: var(--surface);
  text-align: left;
  border-radius: 2px;
  transition: border-color 0.18s var(--ease), transform 0.18s var(--ease);
}

.sample:hover {
  border-color: rgba(28, 26, 21, 0.26);
  transform: translateY(-1px);
}

.sample__img {
  display: block;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  background: var(--paper-deep);
}

.sample__img img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.5s var(--ease);
}

.sample:hover .sample__img img {
  transform: scale(1.035);
}

.sample__name {
  display: block;
  padding: 8px 10px 0;
  font-size: 12.5px;
}

.sample__go {
  display: block;
  padding: 1px 10px 9px;
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: var(--ink-4);
}

.tip-card {
  border-top: 1px solid var(--line);
  padding-top: 14px;
  margin-top: auto;
}

.tip-card ul {
  margin: 10px 0 0;
  padding-left: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tip-card li {
  font-size: 12px;
  color: var(--ink-2);
  padding-left: 13px;
  position: relative;
  line-height: 1.7;
}

.tip-card li::before {
  content: '';
  position: absolute;
  left: 0;
  top: 9px;
  width: 5px;
  height: 1px;
  background: var(--ink-4);
}

/* ── 结果抽屉 ─────────────────────────── */
.detail-wrap {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(24, 22, 18, 0.42);
  backdrop-filter: blur(3px);
  display: flex;
  justify-content: flex-end;
}

.detail {
  width: min(560px, 100%);
  height: 100%;
  overflow-y: auto;
  background: var(--paper);
  border-left: 1px solid var(--line);
  display: flex;
  flex-direction: column;
}

.detail__bar {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 18px;
  background: rgba(246, 243, 236, 0.96);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--line-soft);
}

.detail__bar-left {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.detail__no {
  font-size: 11px;
  color: var(--ink-2);
}

.detail__loading {
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.detail__img {
  position: relative;
  aspect-ratio: 4 / 3;
  background: var(--paper-deep);
  overflow: hidden;
}

.detail__img img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.detail__img-meta {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: space-between;
  padding: 26px 14px 10px;
  font-size: 10.5px;
  color: #f2eee3;
  background: linear-gradient(180deg, transparent, rgba(20, 18, 14, 0.62));
}

.loadbar {
  height: 2px;
  background: rgba(28, 26, 21, 0.1);
  overflow: hidden;
}

.loadbar span {
  display: block;
  width: 40%;
  height: 100%;
  background: var(--moss);
  animation: slide 1.2s ease-in-out infinite;
}

@keyframes slide {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(350%);
  }
}

.detail__body {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.detail__verdict {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.detail__name {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.detail__name h2 {
  font-size: 25px;
}

.detail__name + p {
  margin-top: 4px;
}

.verdict {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  padding-left: 16px;
  border-left: 1px solid var(--line-soft);
  flex: none;
}

.verdict__score {
  font-size: 30px;
  line-height: 1;
  font-weight: 500;
  letter-spacing: -0.03em;
}

.verdict__level {
  font-size: 11.5px;
  letter-spacing: 0.08em;
}

.verdict--fresh .verdict__score,
.verdict--fresh .verdict__level {
  color: var(--moss);
}
.verdict--half .verdict__score,
.verdict--half .verdict__level {
  color: var(--amber);
}
.verdict--bad .verdict__score,
.verdict--bad .verdict__level {
  color: var(--clay);
}

.review {
  border: 1px solid rgba(154, 98, 36, 0.35);
  background: var(--amber-soft);
  padding: 14px;
  border-radius: 2px;
}

.review__title {
  font-size: 13px;
  color: var(--amber);
  font-weight: 500;
}

.review__body {
  font-size: 12px;
  color: var(--ink-2);
  margin-top: 4px;
  line-height: 1.7;
}

.review__form {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  flex-wrap: wrap;
}

.review__form .select {
  flex: 1;
  min-width: 120px;
  height: 34px;
  font-size: 12.5px;
}

.review__part,
.review__fresh {
  flex: 0 0 auto !important;
  min-width: 92px !important;
}

.manual-link {
  align-self: flex-start;
  font-size: 12px;
  color: var(--ink-3);
  border-bottom: 1px solid var(--line);
  padding-bottom: 1px;
  transition: color 0.16s var(--ease), border-color 0.16s var(--ease);
}

.manual-link:hover {
  color: var(--ink);
  border-color: var(--ink);
}

.detail__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.detail__h3 {
  font-size: 13px;
  font-family: var(--sans);
  font-weight: 500;
  letter-spacing: 0.06em;
  color: var(--ink-2);
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line-soft);
}

.facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 18px;
  margin: 0;
}

.facts dt {
  font-size: 9.5px;
}

.facts dd {
  margin: 3px 0 0;
  font-size: 14px;
}

.defects {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.defects li {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 12.5px;
}

.defects li .num {
  margin-left: auto;
  font-size: 10.5px;
}

.defects__sev {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: none;
}

.defects__sev--low {
  background: var(--moss);
}
.defects__sev--mid {
  background: var(--amber);
}
.defects__sev--high {
  background: var(--clay);
}

.advice {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.advice > div {
  display: grid;
  grid-template-columns: 40px 1fr;
  gap: 10px;
  align-items: baseline;
}

.advice .label {
  font-size: 9.5px;
}

.advice p {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.75;
}

.detail__aside {
  font-family: var(--serif);
  font-size: 12.5px;
  color: var(--ink-2);
  border-left: 2px solid var(--moss);
  padding: 2px 0 2px 12px;
  line-height: 1.8;
}

.detail__foot {
  margin-top: auto;
  position: sticky;
  bottom: 0;
  background: rgba(246, 243, 236, 0.97);
  backdrop-filter: blur(10px);
  border-top: 1px solid var(--line);
  padding: 12px 22px calc(12px + env(safe-area-inset-bottom));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.detail__foot-hint {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
}

.detail__actions {
  display: flex;
  gap: 8px;
}

.drawer-enter-active,
.drawer-leave-active {
  transition: opacity 0.24s var(--ease);
}

.drawer-enter-active .detail,
.drawer-leave-active .detail {
  transition: transform 0.32s var(--ease);
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}

.drawer-enter-from .detail,
.drawer-leave-to .detail {
  transform: translateX(24px);
}

/* ── 历史 ─────────────────────────── */
.history {
  margin-top: 36px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}

.history__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  margin-bottom: 16px;
}

.history__head h2 {
  font-size: 17px;
}

.history__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
  gap: 12px;
}

.hcard {
  text-align: left;
  border: 1px solid var(--line-soft);
  background: var(--surface);
  border-radius: 2px;
  overflow: hidden;
  transition: border-color 0.18s var(--ease), transform 0.18s var(--ease);
}

.hcard:hover {
  border-color: rgba(28, 26, 21, 0.24);
  transform: translateY(-1px);
}

.hcard__img {
  display: block;
  position: relative;
  aspect-ratio: 4 / 3;
  background: var(--paper-deep);
}

.hcard__img img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.hcard__ph {
  display: grid;
  place-items: center;
  height: 100%;
  font-size: 11px;
  color: var(--ink-4);
}

.hcard__stamp {
  position: absolute;
  left: 7px;
  bottom: 7px;
  padding: 2px 6px;
  font-size: 10px;
  letter-spacing: 0.04em;
  background: rgba(246, 243, 236, 0.94);
  border: 1px solid rgba(28, 26, 21, 0.12);
}

.hcard__stamp--fresh {
  color: var(--moss);
}
.hcard__stamp--half {
  color: var(--amber);
}
.hcard__stamp--bad {
  color: var(--clay);
}

.hcard__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 8px 10px 10px;
}

.hcard__name {
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hcard__meta {
  font-size: 9.5px;
}

@media (max-width: 980px) {
  .detect__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .dropzone {
    min-height: 240px;
    padding: 30px 20px;
  }

  .samples__grid {
    grid-template-columns: 1fr 1fr;
  }

  .detail {
    width: 100%;
  }

  .detail__body {
    padding: 18px;
  }

  .detail__foot {
    padding: 10px 18px calc(10px + env(safe-area-inset-bottom));
  }

  .detail__actions .btn:disabled {
    display: none;
  }
}
</style>
