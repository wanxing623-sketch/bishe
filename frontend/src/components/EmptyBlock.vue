<script setup>
defineProps({
  title: { type: String, default: '这里还是空的' },
  hint: { type: String, default: '' },
})
</script>

<template>
  <div class="empty">
    <div class="empty__mark" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
    <p class="empty__title">{{ title }}</p>
    <p v-if="hint" class="empty__hint">{{ hint }}</p>
    <slot />
  </div>
</template>

<style scoped lang="scss">
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 44px 20px;
  text-align: center;
}

.empty__mark {
  display: flex;
  gap: 4px;
  margin-bottom: 6px;
}

.empty__mark span {
  width: 3px;
  height: 14px;
  background: var(--line);
}

.empty__mark span:nth-child(2) {
  height: 22px;
  background: rgba(74, 90, 63, 0.35);
  margin-top: -4px;
}

.empty__title {
  font-family: var(--serif);
  font-size: 14.5px;
  color: var(--ink-2);
}

.empty__hint {
  font-size: 12.5px;
  color: var(--ink-4);
  max-width: 36ch;
  line-height: 1.7;
}
</style>
