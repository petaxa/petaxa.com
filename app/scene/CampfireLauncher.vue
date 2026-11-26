<script setup lang="ts">
import { nextTick, ref } from "vue";
import { CAMPFIRE_PANEL_MS } from "./campfire-timing";

defineProps<{ reduced: boolean }>();

const ACTION_BLUR_PX = 8;
const actions = [
  { id: "reset", label: "焚き火をリセット" },
  { id: "kindling", label: "火種を持つ" },
] as const;

const emit = defineEmits<{
  open: [setFocusProgress: (progress: number) => void];
  action: [id: (typeof actions)[number]["id"]];
}>();

const open = ref(false);
const trigger = ref<HTMLButtonElement | null>(null);
const dialog = ref<HTMLDialogElement | null>(null);
const actionGroup = ref<HTMLElement | null>(null);

function setFocusProgress(progress: number): void {
  const group = actionGroup.value;
  if (!open.value || !group) return;
  group.style.filter = progress < 1 ? `blur(${ACTION_BLUR_PX * (1 - progress)}px)` : "";
}

function show(): void {
  if (!dialog.value || dialog.value.open) return;
  dialog.value.showModal();
  open.value = true;
  emit("open", setFocusProgress);
}

function dismiss(): boolean {
  if (!dialog.value?.open) return false;
  dialog.value.close();
  open.value = false;
  return true;
}

async function close(): Promise<void> {
  if (!dismiss()) return;
  await nextTick();
  trigger.value?.focus({ preventScroll: true });
}

function select(id: (typeof actions)[number]["id"]): void {
  if (dismiss()) emit("action", id);
}
</script>

<template>
  <button
    ref="trigger"
    v-show="!open"
    class="launcher"
    :class="{ 'is-reduced': reduced }"
    type="button"
    aria-label="焚き火の操作パネルを開く"
    aria-haspopup="dialog"
    aria-controls="campfire-actions"
    :aria-expanded="open"
    @click="show"
  >
    <span class="launcher-icon" aria-hidden="true"></span>
  </button>
  <dialog
    id="campfire-actions"
    ref="dialog"
    class="panel"
    :class="{ 'is-reduced': reduced }"
    :style="{ '--panel-duration': CAMPFIRE_PANEL_MS + 'ms' }"
    aria-label="焚き火の操作"
    @click.self="close"
    @keydown.esc.stop.prevent="close"
    @cancel.prevent="close"
  >
    <div ref="actionGroup" class="actions">
      <button
        v-for="action in actions"
        :key="action.id"
        class="action"
        type="button"
        @click="select(action.id)"
      >
        <span class="action-icon" :class="action.id" aria-hidden="true"></span>
        {{ action.label }}
      </button>
    </div>
    <button class="launcher" type="button" aria-label="焚き火の操作パネルを閉じる" @click="close">
      <span class="close-icon" aria-hidden="true"></span>
    </button>
  </dialog>
</template>

<style scoped>
.launcher,
.panel {
  color: inherit;
  --launcher-right: max(4.4%, env(safe-area-inset-right));
  --launcher-bottom: max(24px, env(safe-area-inset-bottom));
}

.launcher {
  position: fixed;
  z-index: 6;
  right: var(--launcher-right);
  bottom: var(--launcher-bottom);
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid currentColor;
  border-radius: 13px;
  background: transparent;
  opacity: 0.75;
  transition: opacity 150ms ease;
}

.launcher:hover,
.launcher:focus-visible {
  opacity: 1;
}

.launcher-icon {
  width: 18px;
  height: 18px;
  background: radial-gradient(circle, currentColor 1px, transparent 1.45px) 0 0 / 6px 6px;
}

.close-icon {
  position: relative;
  width: 18px;
  height: 18px;
}

.close-icon::before,
.close-icon::after {
  position: absolute;
  inset: 50% 0 auto;
  height: 1px;
  background: currentColor;
  content: "";
  transform: rotate(45deg);
}

.close-icon::after {
  transform: rotate(-45deg);
}

.panel {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 16px;
  border: 0;
  place-items: center;
  background: transparent;
  opacity: 0;
  pointer-events: none;
  transition:
    opacity var(--panel-duration) ease,
    display var(--panel-duration) allow-discrete,
    overlay var(--panel-duration) allow-discrete;
}

.panel[open] {
  display: grid;
  opacity: 1;
  pointer-events: auto;
}

.panel::backdrop {
  background: transparent;
}

.actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: clamp(8px, 2vw, 22px);
  width: min(100%, 350px);
  perspective: 540px;
  pointer-events: none;
}

.action {
  --reveal-delay: 0ms;
  --reveal-duration: calc(var(--panel-duration) - var(--reveal-delay));
  display: grid;
  place-content: center;
  justify-items: center;
  gap: clamp(10px, 2vw, 16px);
  aspect-ratio: 1;
  padding: 4px;
  border: 1px solid color-mix(in srgb, currentColor 58%, transparent);
  border-radius: clamp(10px, 2vw, 18px);
  background: radial-gradient(ellipse closest-side, rgba(34, 34, 34, 0.3), rgb(34, 34, 34, 86%));
  color: inherit;
  font-size: clamp(13px, 2.3vw, 17px);
  letter-spacing: 0.06em;
  opacity: 0;
  transform: translateY(14px) translateZ(-100px);
  transition:
    opacity var(--reveal-duration) ease var(--reveal-delay),
    transform var(--reveal-duration) ease var(--reveal-delay),
    border-color 160ms ease;
}

.panel[open] .action {
  opacity: 1;
  transform: none;
  pointer-events: auto;
}

.action:nth-child(2) {
  --reveal-delay: 22ms;
}

.action:hover,
.action:focus-visible {
  border-color: currentColor;
}

.action-icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  pointer-events: none;
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 35%));
}

.action-icon::before,
.action-icon::after {
  grid-area: 1 / 1;
  content: "";
}

.reset::before {
  width: 19px;
  height: 19px;
  border: 1px solid currentColor;
  border-left-color: transparent;
  border-radius: 50%;
  transform: rotate(-20deg);
}

.reset::after {
  position: absolute;
  top: 5px;
  left: 5px;
  width: 0;
  height: 0;
  border: 3px solid transparent;
  border-left-color: currentColor;
  transform: rotate(130deg);
}

.kindling::before {
  width: 16px;
  height: 16px;
  border: 1px solid currentColor;
  border-radius: 0 60% 60% 60%;
  transform: rotate(45deg);
}

.kindling::after {
  width: 6px;
  height: 6px;
  border: 1px solid currentColor;
  border-radius: 0 60% 60% 60%;
  transform: translateY(4px) rotate(45deg);
}

.launcher:focus-visible,
.action:focus-visible {
  outline-color: currentColor;
  outline-offset: -4px;
}

@starting-style {
  .panel[open],
  .panel[open] .action {
    opacity: 0;
  }

  .panel[open] .action {
    transform: translateY(14px) translateZ(-100px);
  }
}

.panel.is-reduced,
.panel.is-reduced .action,
.panel.is-reduced .launcher,
.launcher.is-reduced {
  transition: none;
}

@media (max-width: 700px) {
  .launcher,
  .panel {
    --launcher-right: max(6%, env(safe-area-inset-right));
    --launcher-bottom: max(16px, env(safe-area-inset-bottom));
  }
}
</style>
