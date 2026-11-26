import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vite-plus/test";
import * as THREE from "three";
import { Combustion, COMBUSTION_STEP } from "../fire/combustion";
import { FirewoodPhysics, STEP } from "./physics";
import type { PhysicsLog } from "./physics";
import type { FirewoodSize } from "./model";
import { FIREBED_LAYOUT, positionFirebedLog } from "./layout";

// Decode the delivered GLB's real position buffers, without browser texture APIs.
const bytes = readFileSync(new URL("../../assets/firewood/firewood-set.glb", import.meta.url));
const jsonLength = bytes.readUInt32LE(12);
const glb = JSON.parse(bytes.toString("utf8", 20, 20 + jsonLength)) as {
  nodes: { mesh: number; extras: { firewood_size: FirewoodSize }; matrix?: number[] }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { bufferView: number; count: number; byteOffset?: number }[];
  bufferViews: { byteOffset: number; byteStride?: number }[];
};
const worlds: FirewoodPhysics[] = [];
const geometries: THREE.BufferGeometry[] = [];
function log(size: FirewoodSize, x = 0, y = 1, z = 0): PhysicsLog {
  const node = glb.nodes.find((node) => node.extras.firewood_size === size)!;
  const accessor = glb.accessors[glb.meshes[node.mesh].primitives[0].attributes.POSITION];
  const view = glb.bufferViews[accessor.bufferView];
  const positions = new Float32Array(accessor.count * 3);
  for (let i = 0; i < accessor.count; i++)
    for (let j = 0; j < 3; j++) {
      positions[i * 3 + j] = bytes.readFloatLE(
        28 +
          jsonLength +
          view.byteOffset +
          (accessor.byteOffset ?? 0) +
          i * (view.byteStride ?? 12) +
          j * 4,
      );
    }
  const geometry = new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3),
  );
  if (node.matrix) geometry.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
  geometry.center().scale(1.1 / 0.36, 1.1 / 0.36, 1.1 / 0.36);
  geometries.push(geometry);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry));
  group.position.set(x, y, z);
  return { group, size };
}
async function setup(logs: PhysicsLog[], stones = new THREE.Group()): Promise<FirewoodPhysics> {
  const world = await FirewoodPhysics.create(logs, stones, -0.06);
  worlds.push(world);
  return world;
}
function run(physics: FirewoodPhysics, seconds: number): void {
  for (let i = 0; i < seconds / STEP; i++) physics.update(STEP);
}
afterEach(() => {
  worlds.splice(0).forEach((world) => world.dispose());
  geometries.splice(0).forEach((geometry) => geometry.dispose());
});

it("kindles the lower faces of the medium logs before their tops in the starting layout", () => {
  const fire = new Combustion();
  const logs = FIREBED_LAYOUT.map(({ size, model, layer, initiallyLit }) => {
    const item = log(size);
    positionFirebedLog(item.group, model, layer);
    if (initiallyLit) fire.add(item, "top");
    return item;
  });
  const medium = logs
    .filter(({ size }) => size === "medium")
    .map(({ group }) => ({
      group,
      topNormal: new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion),
    }));
  const ignited = new Set<THREE.Group>();
  const litTops = new Set<THREE.Group>();
  for (let step = 1; step <= 15 / COMBUSTION_STEP; step++) {
    fire.step(logs);
    for (const { group, topNormal } of medium) {
      for (const patch of fire.patches(group)) {
        if (!patch.burning) continue;
        ignited.add(group);
        if (patch.normal.dot(topNormal) > 0.99) litTops.add(group);
      }
    }
    if (step === 2 / COMBUSTION_STEP) expect(ignited.size).toBe(0);
  }
  expect(ignited.size).toBe(medium.length);
  expect(litTops.size).toBe(0);
});

describe("Rapier with delivered firewood geometries", () => {
  it.each(["large", "medium", "small"] as const)(
    "stops %s on the visible ground, including a fast thin log",
    async (size) => {
      const item = log(size, 0, 3);
      const physics = await setup([item]);
      physics.entries[0].body.setLinvel({ x: 0, y: -35, z: 0 }, true);
      run(physics, 7);
      const bounds = new THREE.Box3().setFromObject(item.group, true);
      expect(bounds.min.y).toBeGreaterThan(-0.075);
      expect(bounds.min.y).toBeLessThan(-0.03);
      expect(physics.entries[0].body.isSleeping()).toBe(true);
      expect(physics.entries[0].body.mass()).toBeGreaterThan(0);
    },
  );
  it("stacks wood and lets the upper log fall after removing its support", async () => {
    const bottom = log("large", 0, 0.1);
    const top = log("medium", 0, 0.5);
    top.group.rotation.y = Math.PI / 2;
    const physics = await setup([bottom, top]);
    run(physics, 6);
    const height = top.group.position.y;
    expect(height).toBeGreaterThan(0.1);
    expect(top.group.position.y).toBeGreaterThan(bottom.group.position.y + 0.1);
    // Remove the supporting collider; Rapier must wake/fall rather than leave
    // a sleeping upper log suspended in the air.
    physics.entries[0].body.setEnabled(false);
    physics.entries[1].body.wakeUp();
    run(physics, 3);
    expect(top.group.position.y).toBeLessThan(height - 0.08);
  });
  it("keeps the firebed in place and lets newly dropped wood rest on it", async () => {
    const bed = log("large", 0, 0.08);
    bed.initiallyFixed = true;
    const kindling = log("small", 0, 0.8);
    const physics = await setup([bed, kindling]);
    const startingPosition = bed.group.position.clone();
    const startingRotation = bed.group.quaternion.clone();
    run(physics, 4);
    expect(bed.group.position.distanceTo(startingPosition)).toBeLessThan(0.000001);
    expect(bed.group.quaternion.angleTo(startingRotation)).toBeLessThan(0.000001);
    expect(new THREE.Box3().setFromObject(kindling.group, true).min.y).toBeGreaterThan(0.04);
    expect(physics.entries[1].body.isSleeping()).toBe(true);
    expect(physics.update(STEP)).toBe(false);
    expect(physics.pickUp(0)).toBe(true);
    bed.group.position.set(-1.5, 1, 0);
    physics.cancel();
    expect(physics.entries[0].body.isFixed()).toBe(true);
    expect(bed.group.position.distanceTo(startingPosition)).toBeLessThan(0.000001);
    expect(physics.pickUp(0)).toBe(true);
    bed.group.position.set(-1.5, 1, 0);
    physics.release();
    expect(physics.entries[0].body.isDynamic()).toBe(true);
    expect(physics.entries[0].body.mass()).toBeGreaterThan(0);
    run(physics, 3);
    expect(bed.group.position.x).toBeCloseTo(-1.5);
    expect(bed.group.position.y).toBeLessThan(0.3);
  });
  it("adds a replacement before resolving a drop and keeps it through later cancellations", async () => {
    const original = log("large", 2, 0.08);
    const replacement = log("large", 2, 0.08);
    const physics = await setup([original]);
    expect(physics.pickUp(0)).toBe(true);
    physics.release(replacement);
    expect(physics.entries).toHaveLength(2);
    expect(original.group.position.y).toBeGreaterThan(replacement.group.position.y);
    expect(physics.entries[1].group).toBe(replacement.group);
    const before = replacement.group.position.clone();
    expect(physics.pickUp(1)).toBe(true);
    replacement.group.position.set(0, 1, 0);
    physics.cancel();
    expect(physics.entries).toHaveLength(2);
    expect(replacement.group.position.distanceTo(before)).toBeLessThan(0.000001);
    expect(physics.pickUp(1)).toBe(true);
    physics.release(log("large", 2, 0.08));
    expect(physics.entries).toHaveLength(3);
  });
  it("restores the initial arrangement and clears added and carried bodies on reset", async () => {
    const bed = { ...log("medium", 0, 0.1), initiallyFixed: true };
    const stock = log("small", 2, 0.08);
    const physics = await setup([bed, stock]);
    const start = bed.group.position.clone();
    expect(physics.pickUp(0)).toBe(true);
    bed.group.position.set(1, 1, 0);
    physics.release(log("small", 2, 0.08));
    physics.addLog(log("small", 0, 1, 1));
    expect(physics.pickUp(3)).toBe(true);

    physics.reset();

    expect(physics.entries.map(({ group }) => group)).toEqual([bed.group, stock.group]);
    expect(physics.entries[0].body.isFixed()).toBe(true);
    expect(bed.group.position.distanceTo(start)).toBeLessThan(0.000001);
    expect(physics.pickUp(1)).toBe(true);
    physics.cancel();
  });

  it("suspends contact during carry and restores the whole arrangement on cancel", async () => {
    const small = log("small");
    const other = log("medium", 2);
    const physics = await setup([small, other]);
    run(physics, 4);
    const before = small.group.position.clone();
    const rotation = small.group.quaternion.clone();
    const otherBefore = other.group.position.clone();
    expect(physics.pickUp(0)).toBe(true);
    expect(physics.pickUp(1)).toBe(false);
    expect(physics.entries[0].body.isEnabled()).toBe(false);
    small.group.position.set(0, 1, 0);
    small.group.rotation.y = Math.PI / 3;
    run(physics, 1);
    expect(small.group.position.y).toBe(1);
    expect(small.group.rotation.y).toBeCloseTo(Math.PI / 3);
    // A neighbor moves into the return location during carry.
    physics.entries[1].body.setTranslation(before, true);
    physics.cancel();
    expect(small.group.position.distanceTo(before)).toBeLessThan(0.00001);
    expect(small.group.quaternion.angleTo(rotation)).toBeLessThan(0.001);
    expect(other.group.position.distanceTo(otherBefore)).toBeLessThan(0.00001);
    expect(physics.entries[0].body.isDynamic()).toBe(true);
    expect(physics.entries[0].body.linvel().y).toBe(0);
    run(physics, 1);
    expect(small.group.position.distanceTo(before)).toBeLessThan(0.01);
    physics.pickUp(0);
    small.group.position.set(0, 1, 0);
    small.group.rotation.y = Math.PI / 3;
    const dropRotation = small.group.quaternion.clone();
    physics.release();
    const { body } = physics.entries[0];
    expect(body.isEnabled()).toBe(true);
    expect(body.isDynamic()).toBe(true);
    expect(body.translation().y).toBeCloseTo(1);
    expect(dropRotation.angleTo(new THREE.Quaternion().copy(body.rotation()))).toBeLessThan(0.001);
    run(physics, 3);
    expect(small.group.position.y).toBeLessThan(0);
  });
  it("clears transformed stones and the floor before resuming collisions on release", async () => {
    const ring = new THREE.Group();
    const stone = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    geometries.push(stone.geometry);
    stone.position.set(0.8, 0.4, 0);
    stone.scale.set(0.3, 1, 2);
    stone.rotation.y = 0.2;
    ring.add(stone);
    const item = log("small", -0.6, 0.4);
    const physics = await setup([item], ring);
    physics.pickUp(0);
    item.group.position.set(0.8, -2, 0);
    physics.update(60);
    expect(item.group.position.y).toBe(-2);
    physics.release();
    expect(item.group.position.y).toBeGreaterThan(0.9);
    run(physics, 3);
    expect(new THREE.Box3().setFromObject(item.group, true).min.y).toBeCloseTo(0.9, 2);
  });
  it("lands dynamic kindling on a rotated, scaled stone", async () => {
    const ring = new THREE.Group();
    const stone = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    geometries.push(stone.geometry);
    stone.position.set(0, 0.15, 0);
    stone.scale.set(1.5, 0.42, 1.2);
    stone.rotation.y = 0.4;
    ring.add(stone);
    const item = log("small", 0, 2);
    const physics = await setup([item], ring);
    run(physics, 6);
    expect(new THREE.Box3().setFromObject(item.group, true).min.y).toBeCloseTo(0.36, 2);
    expect(physics.entries[0].body.isSleeping()).toBe(true);
  });
  it("does not push other logs during carry and clears them on release", async () => {
    const item = log("small", -1, 0.15);
    const neighbor = log("large", 0.4, 0.15);
    const physics = await setup([item, neighbor]);
    run(physics, 4);
    const before = neighbor.group.position.clone();
    physics.pickUp(0);
    item.group.position.copy(before);
    run(physics, 1);
    expect(item.group.position.distanceTo(before)).toBe(0);
    expect(neighbor.group.position.distanceTo(before)).toBeLessThan(0.001);
    physics.release();
    expect(item.group.position.y).toBeGreaterThan(before.y);
  });
  it("produces the same pose at 30 and 60 fps", async () => {
    const first = log("large");
    const second = log("large");
    const a = await setup([first]);
    const b = await setup([second]);
    for (let i = 0; i < 120; i++) a.update(1 / 30);
    for (let i = 0; i < 240; i++) b.update(1 / 60);
    expect(first.group.position.distanceTo(second.group.position)).toBeLessThan(0.0001);
  });
});
