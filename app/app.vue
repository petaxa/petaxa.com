<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import type { Component } from "vue";
import { Experience } from "./experience";
import Introduction from "./reading/Introduction.vue";
import CampfireLauncher from "./scene/CampfireLauncher.vue";
import type { FiresideWorld } from "./scene/create-scene";

const experience = new Experience();
const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const reduced = ref(motionPreference.matches);
const landscape = ref(false);
const failed = ref(false);
const status = ref("");
const worldComponent = shallowRef<Component>();
const world = shallowRef<FiresideWorld>();
const modeButton = ref<HTMLButtonElement | null>(null);
let savedFocus: HTMLElement | null = null;
let frame = 0;

function announce(message: string): void {
  status.value = message;
}

function onCampfireAction(action: "reset" | "kindling"): void {
  const activeWorld = world.value;
  if (!activeWorld) return;
  if (action === "reset") activeWorld.resetFire();
  else activeWorld.holdKindling();
  activeWorld.canvas.focus({ preventScroll: true });
}

function setMode(next: boolean): void {
  const activeWorld = world.value;
  if (!activeWorld || landscape.value === next) return;
  const { canvas } = activeWorld;
  if (next) {
    savedFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    experience.enterLandscape(window.scrollY);
    document.body.style.top = `-${window.scrollY}px`;
    document.body.style.position = "fixed";
    document.body.style.width = "100%";
    document.body.classList.add("world-mode");
    canvas.tabIndex = 0;
    canvas.focus({ preventScroll: true });
    announce(
      "景色を眺めています。薪をクリックして持ち、もう一度クリックして離せます。Escで自己紹介に戻ります。",
    );
  } else {
    activeWorld.cancelCarry();
    const scroll = experience.returnToReading();
    document.body.classList.remove("world-mode");
    document.body.style.removeProperty("position");
    document.body.style.removeProperty("top");
    document.body.style.removeProperty("width");
    window.scrollTo(0, scroll);
    activeWorld.resetView();
    canvas.tabIndex = -1;
    (savedFocus?.isConnected ? savedFocus : modeButton.value)?.focus({ preventScroll: true });
    announce("元の位置から自己紹介を読めます。");
  }
  landscape.value = next;
  document.body.dataset.mode = experience.mode;
}

function onSceneReady(activeWorld: FiresideWorld): void {
  world.value = activeWorld;
  document.body.dataset.scene = "ready";
  performance.mark("fireside-scene-ready");
}

function onSceneError(error: unknown): void {
  console.error("Could not render the fireside scene", error);
  setMode(false);
  world.value = undefined;
  failed.value = true;
  document.body.dataset.scene = "failed";
}

function onKey(event: KeyboardEvent): void {
  if (event.key !== "Escape" || !landscape.value) return;
  event.preventDefault();
  setMode(false);
}

function onMotionChange(event: MediaQueryListEvent): void {
  reduced.value = event.matches;
}

let mounted = false;
onMounted(() => {
  mounted = true;
  document.body.dataset.mode = "reading";
  document.addEventListener("keydown", onKey);
  motionPreference.addEventListener("change", onMotionChange);
  // Give the reading view a frame before fetching the 3D bundle.
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      void import("./scene/FiresideCanvas.vue")
        .then(({ default: component }) => {
          if (mounted) worldComponent.value = component;
        })
        .catch((error: unknown) => {
          if (mounted) onSceneError(error);
        });
    });
  });
});

onBeforeUnmount(() => {
  mounted = false;
  cancelAnimationFrame(frame);
  setMode(false);
  document.removeEventListener("keydown", onKey);
  motionPreference.removeEventListener("change", onMotionChange);
});
</script>

<template>
  <div class="scene-backdrop" aria-hidden="true"></div>
  <component
    :is="worldComponent"
    v-if="worldComponent && !failed"
    :experience="experience"
    :reduced="reduced"
    @ready="onSceneReady"
    @error="onSceneError"
    @announce="announce"
  />
  <div class="vignette" aria-hidden="true"></div>
  <header class="site-header">
    <button
      ref="modeButton"
      class="scene-toggle"
      type="button"
      :aria-pressed="landscape"
      :disabled="!world"
      @click="setMode(!landscape)"
    >
      {{ landscape ? "自己紹介に戻る" : "焚き火をする" }}
    </button>
    <button class="scene-toggle" type="button" :aria-pressed="reduced" @click="reduced = !reduced">
      {{ reduced ? "動きを戻す" : "動きを抑える" }}
    </button>
  </header>
  <Introduction :landscape="landscape" />
  <CampfireLauncher
    v-if="landscape"
    :reduced="reduced"
    @open="world?.focusView($event)"
    @action="onCampfireAction"
  />
  <div class="sr-only" role="status" aria-live="polite">{{ status }}</div>
  <p class="scene-error" role="status" :hidden="!failed">
    この環境では3Dを表示できませんでした。自己紹介はそのままお読みいただけます。
  </p>
</template>

<style scoped>
.scene-backdrop,
.vignette {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
}

.scene-backdrop {
  background:
    radial-gradient(ellipse at 50% 60%, #67432a55, transparent 35%),
    linear-gradient(#142435, #1b2b38 40%, #101915 65%, #12150f);
  z-index: 0;
}

.vignette {
  z-index: 2;
  pointer-events: none;
  background:
    radial-gradient(ellipse at center, transparent 20%, #080f1944 100%),
    linear-gradient(0deg, #080e1566, transparent 18%, transparent 80%, #080e1522);
}

body:not(.world-mode) .vignette {
  background-color: rgb(0 0 0 / 62%);
}

.world-mode .vignette {
  background: linear-gradient(0deg, #080e1566, transparent 18%, transparent 80%, #080e1522);
}

:global(body.world-mode) {
  overflow: hidden;
}

.site-header {
  position: fixed;
  inset: 24px 4.4% auto auto;
  z-index: 5;
  display: flex;
  gap: clamp(12px, 3vw, 24px);
}

.scene-toggle {
  border: 0;
  border-bottom: 1px solid #8d9b8c44;
  background: none;
  color: #9ca79d;
  font-size: 16px;
  padding: 4px 0;
  white-space: nowrap;
}

.scene-toggle:hover {
  color: #ead2b0;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.scene-error {
  position: fixed;
  bottom: 70px;
  left: 4.4%;
  max-width: 330px;
  font-size: 10px;
  line-height: 1.9;
  color: #c1b394;
  z-index: 6;
}

@media (max-width: 700px) {
  .site-header {
    inset: 20px 6% auto auto;
  }
  .vignette {
    background:
      radial-gradient(ellipse at center, transparent 20%, #070d1844),
      linear-gradient(0deg, #080e1544, transparent 30%);
  }
}
</style>
