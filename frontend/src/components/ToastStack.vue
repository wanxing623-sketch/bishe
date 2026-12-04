<script setup>
import { useUiStore } from '../stores/ui'
const ui = useUiStore()
</script>

<template>
  <div class="toasts" aria-live="polite">
    <TransitionGroup name="toast">
      <button
        v-for="t in ui.toasts"
        :key="t.id"
        class="toast"
        :class="`toast--${t.tone}`"
        @click="ui.dismiss(t.id)"
      >
        <span class="toast__dot" />
        <span>{{ t.message }}</span>
      </button>
    </TransitionGroup>
  </div>
</template>

<style scoped lang="scss">
.toasts {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  z-index: 90;
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
  pointer-events: none;
}

.toast {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 10px 15px;
  background: var(--ink);
  color: var(--paper);
  font-size: 13px;
  border-radius: 2px;
  box-shadow: 0 10px 30px -12px rgba(0, 0, 0, 0.5);
  pointer-events: auto;
  max-width: min(88vw, 460px);
  text-align: left;
}

.toast__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #c9c1ac;
  flex: none;
}

.toast--ok .toast__dot {
  background: #a9c39a;
}

.toast--warn .toast__dot {
  background: #e0b26a;
}

.toast--bad .toast__dot {
  background: #e08a76;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
