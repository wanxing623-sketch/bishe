<script setup>
defineProps({
  index: { type: String, default: '' },
  title: { type: String, required: true },
  lede: { type: String, default: '' },
  en: { type: String, default: '' },
})
</script>

<template>
  <header class="pagehead">
    <div class="pagehead__meta">
      <span v-if="index" class="num pagehead__index">{{ index }}</span>
      <span v-if="en" class="label">{{ en }}</span>
    </div>
    <div class="pagehead__row">
      <div class="pagehead__text">
        <h1>{{ title }}</h1>
        <p v-if="lede" class="pagehead__lede">{{ lede }}</p>
      </div>
      <div class="pagehead__aside">
        <slot name="aside" />
      </div>
    </div>
  </header>
</template>

<style scoped lang="scss">
.pagehead {
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 28px;
}

.pagehead__meta {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.pagehead__index {
  font-size: 10.5px;
  color: var(--moss);
  letter-spacing: 0.1em;
}

.pagehead__index::after {
  content: '';
  display: inline-block;
  width: 18px;
  height: 1px;
  background: var(--line);
  margin-left: 12px;
  vertical-align: middle;
}

.pagehead__row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
}

.pagehead h1 {
  font-size: clamp(26px, 3vw, 36px);
  line-height: 1.28;
  letter-spacing: 0.02em;
  font-weight: 500;
  text-wrap: balance;
}

.pagehead__lede {
  margin-top: 9px;
  font-size: 13.5px;
  color: var(--ink-3);
  max-width: 56ch;
  line-height: 1.8;
}

.pagehead__aside {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

@media (max-width: 720px) {
  .pagehead {
    padding-bottom: 18px;
    margin-bottom: 20px;
  }
  .pagehead__aside {
    width: 100%;
  }
}
</style>
