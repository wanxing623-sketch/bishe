<script setup>
import { computed } from 'vue'
import { pct } from '../lib/format'

const props = defineProps({
  label: { type: String, required: true },
  value: { type: Number, default: 0 },
  target: { type: Number, default: 0 },
  unit: { type: String, default: '' },
  tone: { type: String, default: 'moss' }, // moss | clay | ink | water
})

const width = computed(() => pct(props.value, props.target))
const over = computed(() => props.target > 0 && props.value > props.target * 1.06)
</script>

<template>
  <div class="meter">
    <div class="meter__top">
      <span class="meter__label">{{ label }}</span>
      <span class="meter__num num">
        <b>{{ Math.round(value) }}</b>
        <span class="meter__unit">/ {{ Math.round(target) }}{{ unit }}</span>
      </span>
    </div>
    <div class="meter__track">
      <div
        class="meter__fill"
        :class="[`meter__fill--${tone}`, { 'meter__fill--over': over }]"
        :style="{ width: `${Math.max(width, value > 0 ? 2 : 0)}%` }"
      >
        <span v-if="over" class="meter__over" />
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.meter {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.meter__top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.meter__label {
  font-size: 12.5px;
  color: var(--ink-3);
  letter-spacing: 0.03em;
}

.meter__num {
  font-size: 11.5px;
  color: var(--ink-4);
  white-space: nowrap;
}

.meter__num b {
  font-weight: 500;
  font-size: 14px;
  color: var(--ink);
}

.meter__unit {
  margin-left: 3px;
}

.meter__track {
  position: relative;
  height: 3px;
  background: rgba(28, 26, 21, 0.09);
  overflow: visible;
}

.meter__fill {
  position: relative;
  height: 100%;
  transition: width 0.7s var(--ease);
}

.meter__fill--moss {
  background: var(--moss);
}
.meter__fill--clay {
  background: var(--clay);
}
.meter__fill--ink {
  background: var(--ink);
}
.meter__fill--water {
  background: var(--water);
}

.meter__fill--over {
  background: var(--clay);
}

.meter__over {
  position: absolute;
  right: -3px;
  top: -2px;
  width: 1px;
  height: 7px;
  background: var(--clay);
}
</style>
