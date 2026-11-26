import * as THREE from "three";
import type { FirewoodAsset, FirewoodSize } from "./model";
import type { FirewoodPhysics, PhysicsLog } from "./physics";
import type { createTerrain } from "../terrain/create-terrain";
import { makeTexture } from "../procedural-texture";
import { FIRE, GROUND_Y } from "../layout";
import { FIREBED_LAYOUT, positionFirebedLog, STOCK_LAYOUT } from "./layout";
import type { StockSlot } from "./layout";

const STOCK_FADE_SECONDS = 0.65;
const STOCK_GROUND_GAP = 0.012;
const KINDLING_START_TILT = Math.PI / 9;
type SceneLog = PhysicsLog & { slot?: StockSlot };

export function createSceneFirewood(
  scene: THREE.Scene,
  terrain: Pick<ReturnType<typeof createTerrain>, "ready" | "stones">,
  anisotropy: number,
  announce: (message: string) => void,
  invalidateShadows: () => void,
) {
  let disposed = false;
  let physics: FirewoodPhysics | null = null;
  let loadedFirewood: FirewoodAsset | null = null;

  const bark = makeTexture("bark");
  const end = makeTexture("end");
  const barkMaterial = new THREE.MeshStandardMaterial({
    map: bark,
    color: "#897455",
    roughness: 0.96,
  });
  const endMaterial = new THREE.MeshStandardMaterial({ map: end, roughness: 1 });
  const logGeometry = new THREE.CylinderGeometry(0.11, 0.14, 1.1, 9, 1);
  const allLogs: SceneLog[] = [];
  const placementBounds = new THREE.Box3();
  let fallbackLogsDisposed = false;
  function disposeFallbackLogs(): void {
    if (fallbackLogsDisposed) return;
    fallbackLogsDisposed = true;
    logGeometry.dispose();
    barkMaterial.dispose();
    endMaterial.dispose();
    bark.dispose();
    end.dispose();
  }

  function makeLog(size: FirewoodSize, initiallyFixed = false): SceneLog {
    const group = new THREE.Group();
    if (loadedFirewood) {
      group.add(loadedFirewood.createMesh(size));
    } else {
      const mesh = new THREE.Mesh(logGeometry, [barkMaterial, endMaterial, endMaterial]);
      mesh.rotation.z = Math.PI / 2;
      if (size === "small") mesh.scale.set(0.07, 0.24 / 0.36, 0.07);
      else if (size === "medium") mesh.scale.set(0.37, 0.3 / 0.36, 0.37);
      else if (initiallyFixed) mesh.scale.z = 1.42;
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.userData.firewoodSize = size;
    return { group, size, initiallyFixed };
  }
  function placeOnSurface(log: THREE.Group, surfaceY: number): void {
    log.position.y += surfaceY - placementBounds.setFromObject(log, true).min.y;
  }
  const firebedLogs = FIREBED_LAYOUT.map(({ size, ...pose }) => {
    const entry = makeLog(size, true);
    allLogs.push(entry);
    scene.add(entry.group);
    return { entry, ...pose };
  });
  function positionFirebed(geometry: "model" | "placeholder"): void {
    for (const { entry, model, placeholder, layer } of firebedLogs) {
      positionFirebedLog(
        entry.group,
        geometry === "placeholder" ? (placeholder ?? model) : model,
        layer,
      );
    }
  }
  positionFirebed("placeholder");

  function makeStockLog(slot: StockSlot): SceneLog {
    const log = makeLog(slot.size);
    log.slot = slot;
    log.group.position.set(FIRE.x + slot.offsetX, 0.25, FIRE.z);
    log.group.rotation.y = Math.PI / 2;
    placeOnSurface(log.group, GROUND_Y + STOCK_GROUND_GAP);
    return log;
  }
  for (const slot of STOCK_LAYOUT) {
    const log = makeStockLog(slot);
    allLogs.push(log);
    scene.add(log.group);
  }

  const initialLogCount = allLogs.length;
  let unplacedKindling: SceneLog | undefined;
  let pendingStock: SceneLog | null = null;
  const stockFades = new Map<
    THREE.Group,
    { materials: THREE.Material[]; elapsed: number; finish: () => void }
  >();
  function startStockFade(group: THREE.Group, reduced: boolean): void {
    if (reduced) return;
    const mesh = group.children[0] as THREE.Mesh;
    const original = mesh.material;
    const castsShadow = mesh.castShadow;
    const materials = (Array.isArray(original) ? original : [original]).map((material) => {
      const fade = material.clone();
      fade.transparent = true;
      fade.depthWrite = false;
      fade.opacity = 0;
      return fade;
    });
    mesh.material = Array.isArray(original) ? materials : materials[0];
    mesh.castShadow = false;
    stockFades.set(group, {
      materials,
      elapsed: 0,
      finish() {
        mesh.material = original;
        mesh.castShadow = castsShadow;
        materials.forEach((material) => material.dispose());
        stockFades.delete(group);
        invalidateShadows();
      },
    });
  }
  function discardPendingStock(): void {
    if (!pendingStock) return;
    stockFades.get(pendingStock.group)?.finish();
    scene.remove(pendingStock.group);
    pendingStock = null;
  }

  // Keep first paint and reading available while the shared GLB loads.
  // Carry is enabled only after final visuals and physics are both ready.
  const firewoodReady = import("./model")
    .then(({ loadFirewood }) => {
      if (disposed) return null;
      return loadFirewood(anisotropy);
    })
    .then((asset) => {
      if (!asset) return;
      if (disposed) {
        asset.dispose();
        return;
      }
      loadedFirewood = asset;
      for (const { group, size } of allLogs) {
        group.clear();
        group.add(asset.createMesh(size));
      }
      positionFirebed("model");
      disposeFallbackLogs();
      invalidateShadows();
      performance.mark("fireside-firewood-ready");
    })
    .catch((error: unknown) => {
      console.warn("Firewood model could not load; keeping the placeholder logs.", error);
    });

  void Promise.all([terrain.ready, firewoodReady, import("./physics")])
    .then(async ([, , { FirewoodPhysics }]) => {
      if (disposed) return;
      // Separate the loose wood at rest using its final geometry, before bodies exist.
      for (const { group, slot } of allLogs) {
        if (slot) placeOnSurface(group, GROUND_Y + STOCK_GROUND_GAP);
      }
      const ready = await FirewoodPhysics.create(allLogs, terrain.stones, GROUND_Y);
      if (disposed) {
        ready.dispose();
        return;
      }
      physics = ready;
      performance.mark("fireside-physics-ready");
      document.body.dataset.physics = "ready";
    })
    .catch((error: unknown) => {
      if (disposed) return;
      console.error("Could not initialize firewood physics", error);
      document.body.dataset.physics = "failed";
      announce("薪の物理演算を読み込めませんでした。自己紹介と景色は引き続き楽しめます。");
    });

  return {
    logs: allLogs as readonly PhysicsLog[],
    initiallyLitLogs: firebedLogs
      .filter(({ initiallyLit }) => initiallyLit)
      .map(({ entry }) => entry),
    isFading: (group: THREE.Group) => stockFades.has(group),
    availableStock: () => allLogs.findIndex((log) => log.slot),
    spawnKindling(position: THREE.Vector3): number {
      if (!physics) return -1;
      const log = makeLog("small");
      log.group.position.copy(position);
      log.group.rotation.z = KINDLING_START_TILT;
      physics.addLog(log);
      scene.add(log.group);
      unplacedKindling = log;
      return allLogs.push(log) - 1;
    },
    pickUp(index: number): boolean {
      return physics?.pickUp(index) ?? false;
    },
    replenish(index: number, reduced: boolean) {
      const { group, slot } = allLogs[index];
      stockFades.get(group)?.finish();
      if (!slot) return;
      pendingStock = makeStockLog(slot);
      startStockFade(pendingStock.group, reduced);
      scene.add(pendingStock.group);
    },
    release(index: number) {
      physics?.release(pendingStock ?? undefined);
      unplacedKindling = undefined;
      if (pendingStock) {
        allLogs[index].slot = undefined;
        allLogs.push(pendingStock);
        pendingStock = null;
      }
      invalidateShadows();
    },
    cancel(): void {
      physics?.cancel();
      discardPendingStock();
      const discarded = unplacedKindling;
      if (discarded) {
        physics?.removeLastLog();
        allLogs.pop();
        scene.remove(discarded.group);
        unplacedKindling = undefined;
      }
      invalidateShadows();
    },
    reset() {
      physics?.reset();
      discardPendingStock();
      unplacedKindling = undefined;
      for (const fade of stockFades.values()) fade.finish();
      for (const { group } of allLogs.splice(initialLogCount)) scene.remove(group);
      STOCK_LAYOUT.forEach((slot, index) => {
        allLogs[firebedLogs.length + index].slot = slot;
      });
      invalidateShadows();
    },
    update(delta: number, reduced: boolean) {
      for (const fade of stockFades.values()) {
        fade.elapsed += delta;
        if (reduced || fade.elapsed >= STOCK_FADE_SECONDS) fade.finish();
        else {
          const progress = THREE.MathUtils.smoothstep(fade.elapsed, 0, STOCK_FADE_SECONDS);
          for (const material of fade.materials) material.opacity = progress;
        }
      }
      if (physics?.update(delta)) invalidateShadows();
    },
    dispose() {
      disposed = true;
      discardPendingStock();
      for (const fade of stockFades.values()) fade.finish();
      physics?.dispose();
      for (const { group } of allLogs) scene.remove(group);
      loadedFirewood?.dispose();
      disposeFallbackLogs();
    },
  };
}
