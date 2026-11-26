import { Box3, Matrix4, Ray, Vector3 } from "three";
import type { Group, Mesh } from "three";
import type { PhysicsLog } from "../firewood/physics";
import { FireAir } from "./air";
import type { FireCell } from "./air";

import {
  COMBUSTION_STEP,
  FUEL,
  HEAT,
  LIGHT,
  RADIATION,
  WOOD_PROFILES,
  availableFuel,
  nextSurfaceHeat,
} from "./combustion-model";

export { COMBUSTION_STEP } from "./combustion-model";

export interface ThermalPatch {
  localPosition: Vector3;
  position: Vector3;
  normal: Vector3;
  temperature: number;
  fuel: number;
  char: number;
  burning: boolean;
}

interface Patch extends ThermalPatch {
  localNormal: Vector3;
  neighbors: number[];
  heat: number;
  burningTime: number;
}

interface Obstacle {
  bounds: Box3;
  worldBounds: Box3;
  inverse: Matrix4;
}

interface Wood extends Obstacle {
  mesh: Mesh;
  patches: Patch[];
  profile: (typeof WOOD_PROFILES)[keyof typeof WOOD_PROFILES];
  active: boolean;
}

function obstacle(bounds: Box3, transform: Matrix4): Obstacle {
  return {
    bounds,
    worldBounds: bounds.clone().applyMatrix4(transform),
    inverse: transform.clone().invert(),
  };
}

function makeWood(log: PhysicsLog, previous?: Wood): Wood {
  const mesh = log.group.children[0] as Mesh;
  mesh.updateMatrix();
  mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrix);
  const profile = WOOD_PROFILES[log.size];
  const patches: Patch[] = [];
  const center = bounds.getCenter(new Vector3());
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      const count = axis === 0 ? 1 : profile.sections;
      for (let i = 0; i < count; i++) {
        const localNormal = new Vector3().setComponent(axis, sign);
        const localPosition = center.clone();
        if (axis !== 0)
          localPosition.x = bounds.min.x + ((bounds.max.x - bounds.min.x) * (i + 0.5)) / count;
        localPosition.setComponent(axis, (sign === 1 ? bounds.max : bounds.min).getComponent(axis));
        const old = previous?.patches[patches.length];
        patches.push({
          localPosition,
          localNormal,
          position: new Vector3(),
          normal: new Vector3(),
          temperature: old?.temperature ?? 0,
          fuel: old?.fuel ?? 1,
          char: old?.char ?? 0,
          burning: old?.burning ?? false,
          neighbors: [],
          heat: 0,
          burningTime: old?.burningTime ?? 0,
        });
      }
    }
  }
  // Adjacent surface samples exchange heat along and around the grain.
  const spacing = (bounds.max.x - bounds.min.x) / profile.sections;
  for (const [i, patch] of patches.entries()) {
    for (const [j, other] of patches.entries()) {
      const along = Math.abs(patch.localPosition.x - other.localPosition.x);
      const alignment = patch.localNormal.dot(other.localNormal);
      if (
        i !== j &&
        (alignment === 1 ? along < spacing * 1.1 : alignment === 0 && along < spacing * 0.55)
      )
        patch.neighbors.push(j);
    }
  }
  return {
    ...obstacle(bounds, log.group.matrixWorld),
    mesh,
    profile,
    patches,
    active: true,
  };
}

interface Radiation {
  wood: Wood;
  patch: Patch;
  power: number;
}

function strongestRadiators(active: readonly Wood[]): Radiation[] {
  const sources: Radiation[] = [];
  for (const wood of active) {
    for (const patch of wood.patches) {
      if (patch.burning)
        sources.push({ wood, patch, power: wood.profile.power * availableFuel(patch.fuel) });
    }
  }
  // Prioritize the strongest hot surfaces so radiation work stays bounded as wood is added.
  sources.sort((a, b) => b.power - a.power);
  return sources.slice(0, RADIATION.maxSources);
}

export class Combustion {
  air = new FireAir();
  private wood = new Map<Group, Wood>();
  private readonly stones: Obstacle[] = [];
  private readonly point = new Vector3();
  private readonly direction = new Vector3();
  private readonly end = new Vector3();
  private readonly hit = new Vector3();
  private readonly ray = new Ray();
  cells: FireCell[] = [];
  power = 0;
  private starter: Group | undefined;

  get heldStarter(): Group | undefined {
    return this.starter;
  }

  releaseStarter(): void {
    this.starter = undefined;
  }

  add(log: PhysicsLog, ignition: "top" | "held"): void {
    log.group.updateMatrixWorld(true);
    const wood = makeWood(log);
    if (ignition === "held") this.starter = log.group;
    for (const patch of wood.patches) {
      if (ignition === "held" || patch.localNormal.y === 1) {
        patch.temperature = HEAT.kindlingStart;
        patch.burning = true;
        patch.burningTime = FUEL.airFeedRampSeconds;
      }
    }
    this.wood.set(log.group, wood);
  }

  snapshot() {
    const wood = new Map<Group, Wood>();
    for (const [group, state] of this.wood) {
      wood.set(group, {
        ...state,
        worldBounds: state.worldBounds.clone(),
        inverse: state.inverse.clone(),
        patches: state.patches.map((patch) => ({
          ...patch,
          position: patch.position.clone(),
          normal: patch.normal.clone(),
        })),
      });
    }
    return { wood, air: this.air.snapshot(), cells: this.cells, power: this.power };
  }

  restore(snapshot: ReturnType<Combustion["snapshot"]>): void {
    this.wood = snapshot.wood;
    this.air.restore(snapshot.air);
    this.cells = snapshot.cells;
    this.power = snapshot.power;
    this.releaseStarter();
    this.air.beginObstacles();
    for (const wood of this.wood.values()) {
      if (wood.active) this.air.block(wood.worldBounds, wood.bounds, wood.inverse, this.point);
    }
  }

  reset(stones: Group, initiallyLit: readonly PhysicsLog[]): void {
    this.wood.clear();
    this.air = new FireAir();
    this.cells = [];
    this.power = 0;
    this.releaseStarter();
    this.setStones(stones);
    for (const log of initiallyLit) this.add(log, "top");
  }

  setStones(group: Group): void {
    this.stones.length = 0;
    group.updateMatrixWorld(true);
    group.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingBox();
      this.stones.push(obstacle(mesh.geometry.boundingBox!.clone(), mesh.matrixWorld));
    });
    // Clear the previous static stamp before installing the loaded stone geometry.
    this.air.clearObstacles();
    for (const stone of this.stones)
      this.air.block(stone.worldBounds, stone.bounds, stone.inverse, this.point);
    this.air.keepObstacles();
  }

  patches(group: Group): readonly ThermalPatch[] {
    return this.wood.get(group)?.patches ?? [];
  }

  private occludes(block: Obstacle, from: Vector3, to: Vector3): boolean {
    if (!this.ray.intersectBox(block.worldBounds, this.hit)) return false;
    this.point.copy(from).applyMatrix4(block.inverse);
    this.end.copy(to).applyMatrix4(block.inverse);
    this.direction.subVectors(this.end, this.point);
    const length = this.direction.length();
    this.direction.multiplyScalar(1 / Math.max(length, 1e-6));
    // Intersect in object space. The hit must lie on the segment, not behind the receiver.
    const ray = this.localRay.set(this.point, this.direction);
    return (
      ray.intersectBox(block.bounds, this.hit) !== null &&
      this.hit.distanceToSquared(this.point) < length * length
    );
  }

  private readonly localRay = new Ray();

  private positionWood(logs: readonly PhysicsLog[]): Wood[] {
    const dt = COMBUSTION_STEP;
    const active: Wood[] = [];
    this.air.beginObstacles();
    for (const log of logs) {
      const old = this.wood.get(log.group);
      log.group.updateMatrixWorld();
      const wood = old?.mesh === log.group.children[0] ? old : makeWood(log, old);
      if (old !== wood) this.wood.set(log.group, wood);
      wood.worldBounds.copy(wood.bounds).applyMatrix4(log.group.matrixWorld);
      wood.active = this.air.intersects(wood.worldBounds);
      if (wood.active) {
        wood.inverse.copy(log.group.matrixWorld).invert();
        this.air.block(wood.worldBounds, wood.bounds, wood.inverse, this.point);
        active.push(wood);
      }
      for (const patch of wood.patches) {
        patch.position.copy(patch.localPosition).applyMatrix4(log.group.matrixWorld);
        patch.normal.copy(patch.localNormal).transformDirection(log.group.matrixWorld);
        if (!wood.active) {
          if (log.group === this.heldStarter && patch.burning) {
            // A lit starter remains fuelled while carried outside the campfire's air grid.
            patch.fuel = Math.max(0, patch.fuel - dt * wood.profile.burn * patch.temperature);
            patch.char = 1 - patch.fuel;
          } else {
            patch.temperature *= 1 - dt * HEAT.outsideCooling;
          }
          patch.burning &&= patch.temperature > HEAT.extinction && patch.fuel > 0;
        }
      }
    }

    return active;
  }

  private radiationAt(
    wood: Wood,
    patch: Patch,
    active: readonly Wood[],
    radiators: readonly Radiation[],
  ): number {
    let radiation = 0;
    for (const source of radiators) {
      if (source.wood === wood) continue;
      this.direction.subVectors(source.patch.position, patch.position);
      const distanceSq = this.direction.lengthSq();
      if (distanceSq < RADIATION.distanceEpsilon || distanceSq > RADIATION.rangeSquared) continue;
      this.direction.multiplyScalar(1 / Math.sqrt(distanceSq));
      const facing = patch.normal.dot(this.direction);
      if (facing <= 0) continue;
      this.ray.set(source.patch.position, this.direction.negate());
      if (
        active.some(
          (block) =>
            block !== source.wood &&
            block !== wood &&
            this.occludes(block, source.patch.position, patch.position),
        ) ||
        this.stones.some((block) => this.occludes(block, source.patch.position, patch.position))
      )
        continue;
      radiation +=
        (source.power * facing * RADIATION.transfer) / (distanceSq + RADIATION.falloffBias);
    }
    return radiation;
  }

  step(logs: readonly PhysicsLog[]): void {
    const dt = COMBUSTION_STEP;
    const active = this.positionWood(logs);
    const radiators = strongestRadiators(active);
    for (const wood of active) {
      for (const patch of wood.patches) {
        this.point.copy(patch.position).addScaledVector(patch.normal, HEAT.airSampleOffset);
        const airHeat = this.air.temperature(this.point);
        const radiation = this.radiationAt(wood, patch, active, radiators);
        let conduction = 0;
        for (const neighbor of patch.neighbors)
          conduction += wood.patches[neighbor].temperature - patch.temperature;
        patch.heat = nextSurfaceHeat(patch, wood.profile.capacity, airHeat, radiation, conduction);
      }
    }

    for (const wood of active) {
      for (const patch of wood.patches) {
        patch.temperature = Math.min(HEAT.maxTemperature, patch.heat);
        this.point.copy(patch.position).addScaledVector(patch.normal, HEAT.gasFeedOffset);
        const hotAir = this.air.temperature(this.point);
        const wasBurning = patch.burning;
        patch.burning =
          patch.fuel > 0 &&
          (wasBurning
            ? patch.temperature > HEAT.extinction
            : patch.temperature >= HEAT.ignition && (hotAir > HEAT.hotAir || radiators.length > 0));
        patch.burningTime =
          wasBurning && patch.burning
            ? Math.min(FUEL.airFeedRampSeconds, patch.burningTime + dt)
            : 0;
        const gas =
          Math.max(0, patch.temperature - HEAT.pyrolysis) *
          wood.profile.power *
          availableFuel(patch.fuel);
        if (patch.burning) {
          patch.fuel = Math.max(
            0,
            patch.fuel -
              dt * wood.profile.burn * Math.min(FUEL.maxTemperatureFactor, patch.temperature),
          );
          patch.char = 1 - patch.fuel;
          const ramp = patch.burningTime / FUEL.airFeedRampSeconds;
          const gasMultiplier = FUEL.heatedGas + (FUEL.burningGas - FUEL.heatedGas) * ramp;
          this.air.feed(
            patch.position,
            patch.normal,
            FUEL.airHeat * wood.profile.power * ramp,
            gas * gasMultiplier,
          );
        } else if (gas > 0) {
          this.air.feed(patch.position, patch.normal, 0, gas * FUEL.heatedGas);
        }
      }
    }
    this.air.step(dt);
    this.cells = this.air.visibleCells().sort((a, b) => b.glow - a.glow);
    let glow = 0;
    for (const cell of this.cells) glow += cell.glow;
    this.power = LIGHT.maxPower * (1 - Math.exp(-glow * LIGHT.response));
  }
}
