<script setup>
import { computed } from 'vue'
import { levelClass } from '../lib/format'

const props = defineProps({
  level: { type: String, default: '' },
  dot: { type: Boolean, default: true },
})

const cls = computed(() => `tag tag--${levelClass(props.level)}`)
</script>

<template>
  <span :class="cls">
    <i v-if="dot" class="dot" />
    {{ level || '未判定' }}
  </span>
</template>

<style scoped lang="scss">
.dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  display: inline-block;
}
</style>
