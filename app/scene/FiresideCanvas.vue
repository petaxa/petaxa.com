<script setup lang="ts">
import { TresCanvas } from "@tresjs/core";
import type { TresContext, TresRendererSetupContext } from "@tresjs/core";
import { onBeforeUnmount, toValue, watch } from "vue";
import { ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace } from "three";
import { WebGPURenderer } from "three/webgpu";
import type { Experience } from "../experience";
import { createScene } from "./create-scene";
import type { FiresideWorld } from "./create-scene";
import { createSceneCamera } from "./camera";

const props = defineProps<{ experience: Experience; reduced: boolean }>();
const emit = defineEmits<{
  ready: [world: FiresideWorld];
  error: [error: unknown];
  announce: [message: string];
}>();

const view = createSceneCamera();
let world: ReturnType<typeof createScene> | undefined;
let stopWatchingSize: (() => void) | undefined;
let stopLoop: (() => void) | undefined;
let elapsed = 0;
let active = true;
let ready = false;

function createRenderer({ canvas }: TresRendererSetupContext): WebGPURenderer {
  const renderer = new WebGPURenderer({
    canvas: toValue(canvas),
    antialias: true,
    alpha: false,
    powerPreference: "low-power",
  });
  renderer.onDeviceLost = (info) => {
    if (active) emit("error", new Error(info.message));
  };
  return renderer;
}

function setupScene(context: TresContext): void {
  const renderer = context.renderer.instance;
  if (!(renderer instanceof WebGPURenderer)) return;
  stopLoop = context.renderer.loop.stop;
  try {
    world = createScene(context.scene.value, renderer, view, props.experience, (message) => {
      emit("announce", message);
    });
    world.setReduced(props.reduced);
    const { width, height } = context.sizes;
    stopWatchingSize = watch(
      [width, height],
      ([w, h]) => {
        if (w > 0 && h > 0) world?.resize(w, h);
      },
      { immediate: true },
    );
    const canvas = world.canvas;
    canvas.dataset.backend = "isWebGPUBackend" in renderer.backend ? "webgpu" : "webgl2";
    canvas.addEventListener("webglcontextlost", onContextLost);
    context.renderer.replaceRenderFunction((notifyFrameRendered) => {
      if (!active || document.hidden || !world) return;
      try {
        renderer.render(context.scene.value, view.camera);
        notifyFrameRendered();
        if (!ready) {
          ready = true;
          emit("ready", world);
        }
      } catch (error) {
        emit("error", error);
      }
    });
  } catch (error) {
    emit("error", error);
  }
}

function onContextLost(event: Event): void {
  event.preventDefault();
  if (active) emit("error", new Error("The graphics context was lost"));
}

function updateFrame({ delta }: { delta: number }): void {
  if (!active || document.hidden || !world) return;
  const step = Math.min(delta, 0.05);
  elapsed += step;
  world.update(elapsed, step);
}

watch(
  () => props.reduced,
  (value) => world?.setReduced(value),
);
onBeforeUnmount(() => {
  active = false;
  stopWatchingSize?.();
  stopLoop?.();
  world?.canvas.removeEventListener("webglcontextlost", onContextLost);
  world?.dispose();
});
</script>

<template>
  <TresCanvas
    class="fireside-canvas"
    aria-label="地面と石に囲まれた、小さな焚き火"
    tabindex="-1"
    window-size
    :camera="view.camera"
    :renderer="createRenderer"
    :dpr="[0.5, 1.5]"
    :fps-limit="reduced ? 30 : 60"
    :tone-mapping="ACESFilmicToneMapping"
    :output-color-space="SRGBColorSpace"
    :shadow-map-type="PCFShadowMap"
    shadows
    @ready="setupScene"
    @before-loop="updateFrame"
    @error="emit('error', $event)"
  />
</template>

<style scoped>
.fireside-canvas {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  display: block;
  outline: none;
  touch-action: auto !important;
}

.world-mode .fireside-canvas {
  touch-action: none !important;
  cursor: default;
}

.world-mode .fireside-canvas.is-hovering {
  cursor: grab;
}

.world-mode .fireside-canvas.is-holding {
  cursor: grabbing;
}
</style>
