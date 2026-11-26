import * as THREE from "three";
import type { MeshBasicNodeMaterial } from "three/webgpu";
import { createFlameMaterial } from "./flame-material";
import { COMBUSTION_STEP, Combustion } from "./combustion";
import { createFireDebug } from "./debug";
import type { FireCell } from "./air";
import { WoodScorch } from "./scorch";
import type { createSceneFirewood } from "../firewood/create-firewood";
import type { PhysicsLog } from "../firewood/physics";
import { FIRE } from "../layout";

const FIRE_LIGHT = { scale: 36, flickerRate: 7, flickerAmount: 0.06, response: 8 };
const FLAME_VISUALS = {
  response: 18,
  minimumStrength: 0.018,
  baseOffset: 0.1,
  driftTilt: 0.3,
  readingStrength: 0.34,
  landscapeStrength: 0.78,
};
const SPARK_SOURCE_COUNT = 8;
const EMBER_POWER_THRESHOLD = 0.04;
const FLAME_SLOTS = 32;
const ACTIVE_FLAMES = 24;
const SPARK_COUNT = 14;
const SCORCH_INTERVAL = 0.5;

function fireLightIntensity(power: number, time: number): number {
  const flicker =
    1 -
    FIRE_LIGHT.flickerAmount +
    Math.sin(time * FIRE_LIGHT.flickerRate) * FIRE_LIGHT.flickerAmount;
  return FIRE_LIGHT.scale * power * flicker;
}

export function createFireLight(scene: THREE.Scene): THREE.PointLight {
  const fireLight = new THREE.PointLight("#ffac52", 0, 11, 2);
  fireLight.position.copy(FIRE).add(new THREE.Vector3(0, 0.8, 0));
  fireLight.castShadow = true;
  fireLight.shadow.mapSize.set(512, 512);
  fireLight.shadow.camera.near = 0.15;
  fireLight.shadow.camera.far = 10;
  fireLight.shadow.bias = -0.003;
  fireLight.shadow.normalBias = 0.04;
  scene.add(fireLight);

  return fireLight;
}

export function createFireEffects(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  fireLight: THREE.PointLight,
  combustion: Combustion,
  wood: Pick<ReturnType<typeof createSceneFirewood>, "logs" | "isFading">,
  random: () => number,
  debug: boolean,
) {
  const scorch = new WoodScorch();
  let combustionAccumulator = COMBUSTION_STEP;
  let scorchAccumulator = 0;
  const flames: {
    mesh: THREE.Mesh<THREE.PlaneGeometry, MeshBasicNodeMaterial>;
    shader: ReturnType<typeof createFlameMaterial>;
    cell: FireCell | undefined;
    strength: number;
    target: number;
  }[] = [];
  const flameGeometry = new THREE.PlaneGeometry(1, 1, 1, 8).translate(0, 0.45, 0);
  const kindlingShader = createFlameMaterial();
  kindlingShader.strength.value = 0.78;
  const kindlingFlame = new THREE.Mesh(flameGeometry, kindlingShader.material);
  kindlingFlame.scale.set(0.17, 0.2, 1);
  kindlingFlame.visible = false;
  scene.add(kindlingFlame);
  for (let i = 0; i < FLAME_SLOTS; i++) {
    const shader = createFlameMaterial();
    const flame = new THREE.Mesh(flameGeometry, shader.material);
    flame.visible = false;
    flames.push({ mesh: flame, shader, cell: undefined, strength: 0, target: 0 });
    scene.add(flame);
  }
  const embers = new THREE.Group();
  scene.add(embers);
  const emberMaterial = new THREE.MeshBasicMaterial({ color: "#ef6f25", toneMapped: false });
  for (let i = 0; i < SPARK_COUNT; i++) {
    const ember = new THREE.Mesh(new THREE.IcosahedronGeometry(0.028, 0), emberMaterial);
    ember.position.set(FIRE.x + (random() - 0.5) * 0.8, 0.015, (random() - 0.5) * 0.6);
    ember.scale.y = 0.3;
    embers.add(ember);
  }
  const sparkTransform = new THREE.Matrix4();
  const sparks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.007, 0),
    new THREE.MeshBasicMaterial({
      color: "#ffc274",
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    }),
    SPARK_COUNT,
  );
  sparks.frustumCulled = false;
  sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(sparks);

  const debugFire = debug ? createFireDebug(scene, combustion, wood.logs) : null;
  let restoreCarry: (() => void) | undefined;

  function updateScorch(): void {
    for (const { group } of wood.logs) {
      if (!wood.isFading(group)) scorch.update(group, combustion.patches(group));
    }
  }

  function assignFlames(): void {
    const cells = new Map(combustion.cells.slice(0, ACTIVE_FLAMES).map((cell) => [cell.id, cell]));
    for (const flame of flames) {
      const cell = flame.cell && cells.get(flame.cell.id);
      flame.target = cell ? Math.min(1, Math.sqrt(cell.glow)) : 0;
      if (cell) {
        flame.cell = cell;
        cells.delete(cell.id);
      }
    }
    for (const cell of cells.values()) {
      const slot = flames.find((flame) => flame.cell === undefined);
      if (!slot) break;
      slot.cell = cell;
      slot.target = Math.min(1, Math.sqrt(cell.glow));
    }
  }

  function update(time: number, delta: number, reading: boolean, reduced: boolean): void {
    combustionAccumulator += delta;
    while (combustionAccumulator >= COMBUSTION_STEP) {
      combustion.step(wood.logs);
      combustionAccumulator -= COMBUSTION_STEP;
      assignFlames();
      scorchAccumulator += COMBUSTION_STEP;
      if (scorchAccumulator >= SCORCH_INTERVAL) {
        scorchAccumulator -= SCORCH_INTERVAL;
        updateScorch();
      }
      debugFire?.update();
    }
    const t = reduced ? 0 : time;
    kindlingShader.time.value = t;
    const starter = combustion.heldStarter;
    kindlingFlame.visible = !!starter && combustion.patches(starter).some((patch) => patch.burning);
    if (starter && kindlingFlame.visible) {
      kindlingFlame.position.set(0.12, 0.02, 0);
      starter.localToWorld(kindlingFlame.position);
      kindlingFlame.quaternion.copy(camera.quaternion);
    }
    const cells = combustion.cells;
    const light = fireLightIntensity(combustion.power, t);
    fireLight.intensity +=
      (light - fireLight.intensity) * (1 - Math.exp(-delta * FIRE_LIGHT.response));
    embers.visible = combustion.power > EMBER_POWER_THRESHOLD;
    const ease = 1 - Math.exp(-delta * FLAME_VISUALS.response);
    for (const flame of flames) {
      const { mesh, cell, shader } = flame;
      flame.strength += (flame.target - flame.strength) * ease;
      const strength = flame.strength;
      if (!cell || (flame.target === 0 && strength < FLAME_VISUALS.minimumStrength)) {
        mesh.visible = false;
        flame.cell = undefined;
        flame.strength = 0;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(cell.x, cell.y - FLAME_VISUALS.baseOffset, cell.z);
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateZ(-cell.driftX * FLAME_VISUALS.driftTilt);
      mesh.scale.set(0.21 + 0.28 * strength, 0.17 + 0.53 * strength + 0.14 * cell.rise, 1);
      shader.time.value = t + cell.id * 0.137;
      shader.strength.value =
        strength * (reading ? FLAME_VISUALS.readingStrength : FLAME_VISUALS.landscapeStrength);
    }
    sparks.visible = !reduced && cells.length > 0;
    if (!sparks.visible) return;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const cell = cells[i % Math.min(SPARK_SOURCE_COUNT, cells.length)];
      const age = (t * 0.45 + i / SPARK_COUNT) % 1;
      sparkTransform.makeTranslation(
        cell.x + cell.driftX * age + Math.sin(age * 6 + i) * 0.15 * age,
        cell.y + age * (0.3 + cell.rise),
        cell.z + cell.driftZ * age + Math.cos(i * 8) * 0.12,
      );
      sparks.setMatrixAt(i, sparkTransform);
    }
    sparks.instanceMatrix.needsUpdate = true;
  }

  return {
    update,
    beginCarry() {
      const snapshot = combustion.snapshot();
      const tick = combustionAccumulator;
      const scorchTick = scorchAccumulator;
      const intensity = fireLight.intensity;
      const flameStates = flames.map(({ cell, strength, target }) => ({ cell, strength, target }));
      restoreCarry = () => {
        combustion.restore(snapshot);
        combustionAccumulator = tick;
        scorchAccumulator = scorchTick;
        fireLight.intensity = intensity;
        flames.forEach((flame, index) => Object.assign(flame, flameStates[index]));
        // Restore base meshes, including any discarded starter, before applying the saved char.
        scorch.dispose();
        updateScorch();
        debugFire?.update();
      };
    },
    commitCarry() {
      restoreCarry = undefined;
      combustion.releaseStarter();
      kindlingFlame.visible = false;
    },
    cancelCarry() {
      restoreCarry?.();
      restoreCarry = undefined;
      kindlingFlame.visible = false;
    },
    lightHeldStarter(log: PhysicsLog) {
      combustion.add(log, "held");
    },
    reset() {
      restoreCarry = undefined;
      scorch.dispose();
      combustionAccumulator = COMBUSTION_STEP;
      scorchAccumulator = 0;
      for (const flame of flames) {
        flame.cell = undefined;
        flame.target = flame.strength = 0;
        flame.mesh.visible = false;
      }
      kindlingFlame.visible = false;
      fireLight.intensity = 0;
      embers.visible = sparks.visible = false;
    },
    dispose() {
      restoreCarry = undefined;
      scorch.dispose();
      scene.remove(kindlingFlame);
      kindlingShader.material.dispose();
      debugFire?.dispose();
      sparks.dispose();
      fireLight.dispose();
    },
  };
}
