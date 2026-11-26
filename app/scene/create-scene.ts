import * as THREE from "three";
import type { WebGPURenderer } from "three/webgpu";
import type { Experience } from "../experience";
import { Combustion } from "./fire/combustion";
import { createFireEffects, createFireLight } from "./fire/effects";
import { createFirewoodControls } from "./firewood/controls";
import { seededRandom } from "./procedural-texture";
import { createSceneCamera } from "./camera";
import { CAMPFIRE_CAMERA_RECENTER_MS, CAMPFIRE_PANEL_MS } from "./campfire-timing";
import { createSceneFirewood } from "./firewood/create-firewood";
import { createTerrain } from "./terrain/create-terrain";

const MAX_TEXTURE_ANISOTROPY = 4;
const READING_EXPOSURE = 0.65;
const LANDSCAPE_EXPOSURE = 1.12;
const LANDSCAPE_SEED = 8;
// Linear RGB that ACES maps to the original #172535 sky at exposure 1.
const SKY_BEFORE_TONE_MAPPING = new THREE.Color(0.02203, 0.03609, 0.05624);

export interface FiresideWorld {
  canvas: HTMLCanvasElement;
  resetView: () => void;
  focusView: (onProgress: (progress: number) => void) => void;
  cancelCarry: () => void;
  resetFire: () => void;
  holdKindling: () => void;
}

function decorateSky(scene: THREE.Scene): void {
  const disc = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 16, 12),
    new THREE.MeshBasicMaterial({ color: "#aeb9bf", fog: false }),
  );
  disc.position.set(12, 17, -48);
  scene.add(disc);
}

function disposeSceneGeometry(scene: THREE.Scene): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material])
      materials.add(material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}

export function createScene(
  scene: THREE.Scene,
  renderer: WebGPURenderer,
  view: ReturnType<typeof createSceneCamera>,
  experience: Experience,
  announce: (text: string) => void,
) {
  const canvas = renderer.domElement as HTMLCanvasElement;
  const sky = new THREE.Color();
  const fog = new THREE.FogExp2(sky, 0.046);
  scene.background = sky;
  scene.fog = fog;

  scene.add(new THREE.HemisphereLight("#9eb7db", "#343024", 1.0));
  const moon = new THREE.DirectionalLight("#abc4e1", 1.1);
  moon.position.set(-5, 12, -8);
  scene.add(moon);
  const fireLight = createFireLight(scene);
  fireLight.shadow.autoUpdate = false;
  fireLight.shadow.needsUpdate = true;

  const random = seededRandom(LANDSCAPE_SEED);
  const anisotropy = Math.min(MAX_TEXTURE_ANISOTROPY, renderer.getMaxAnisotropy());
  const invalidateShadows = () => {
    fireLight.shadow.needsUpdate = true;
  };
  const combustion = new Combustion();
  const terrain = createTerrain(scene, anisotropy, random, invalidateShadows, (stones) => {
    combustion.setStones(stones);
  });
  const wood = createSceneFirewood(scene, terrain, anisotropy, announce, invalidateShadows);
  for (const log of wood.initiallyLitLogs) combustion.add(log, "top");
  combustion.setStones(terrain.stones);

  const debug = new URLSearchParams(window.location.search).get("fireDebug") === "1";
  const fire = createFireEffects(scene, view.camera, fireLight, combustion, wood, random, debug);
  decorateSky(scene);
  const controls = createFirewoodControls(
    canvas,
    experience,
    view,
    wood,
    announce,
    invalidateShadows,
    fire,
  );
  let reduced = false;
  let previousExposure = 0;
  let focusElapsedMs = 0;
  let reportFocusProgress: ((progress: number) => void) | undefined;

  function updateViewFocus(delta: number): number | undefined {
    if (!reportFocusProgress) return;
    focusElapsedMs += delta * 1000;
    const panelProgress = reduced
      ? 1
      : THREE.MathUtils.smoothstep(focusElapsedMs, 0, CAMPFIRE_PANEL_MS);
    const cameraProgress = reduced
      ? 1
      : THREE.MathUtils.smoothstep(focusElapsedMs, 0, CAMPFIRE_CAMERA_RECENTER_MS);
    reportFocusProgress(panelProgress);
    if (panelProgress === 1 && cameraProgress === 1) reportFocusProgress = undefined;
    return cameraProgress;
  }

  return {
    canvas,
    resize(width: number, height: number) {
      view.resize(width, height);
      invalidateShadows();
      controls.resize();
    },
    setReduced(value: boolean) {
      reduced = value;
      controls.setReduced(value);
    },
    resetView() {
      reportFocusProgress = undefined;
      view.reset();
      controls.resetView();
    },
    focusView(onProgress: (progress: number) => void) {
      if (reduced) {
        reportFocusProgress = undefined;
        view.reset();
        onProgress(1);
        return;
      }
      view.startCentering();
      focusElapsedMs = 0;
      reportFocusProgress = onProgress;
      onProgress(0);
    },
    cancelCarry() {
      if (controls.cancelCarry()) fire.cancelCarry();
    },
    resetFire() {
      experience.release();
      controls.resetView();
      // Restore base materials before returning the original wood to its starting poses.
      fire.reset();
      wood.reset();
      combustion.reset(terrain.stones, wood.initiallyLitLogs);
      announce("焚き火を最初の状態に戻しました。");
    },
    holdKindling() {
      const log = controls.holdKindling();
      if (log) fire.lightHeldStarter(log);
    },
    update(time: number, delta: number) {
      const reading = experience.mode === "reading";
      const exposure = reading ? READING_EXPOSURE : LANDSCAPE_EXPOSURE;
      if (exposure !== previousExposure) {
        previousExposure = exposure;
        renderer.toneMappingExposure = exposure;
        sky.copy(SKY_BEFORE_TONE_MAPPING).multiplyScalar(1 / exposure);
        fog.color.copy(sky);
      }
      view.update(delta, !reading && !reduced, updateViewFocus(delta));
      controls.updateCarry();
      wood.update(delta, reduced);
      fire.update(time, delta, reading, reduced);
      controls.updateHover();
    },
    dispose() {
      controls.dispose();
      fire.dispose();
      wood.dispose();
      terrain.dispose();
      disposeSceneGeometry(scene);
      scene.clear();
    },
  };
}
