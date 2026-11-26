import { Ray, Vector3 } from "three";
import type { Box3, Matrix4 } from "three";
import { HEAT } from "./combustion-model";
import { GROUND_Y } from "../layout";

const CELL = 0.2;
const WIDTH = 16;
const HEIGHT = 18;
const STRIDE = WIDTH * WIDTH;
const COUNT = STRIDE * HEIGHT;
const EDGE = (WIDTH * CELL) / 2;
const FLOOR = GROUND_Y;
const SURFACE_CLEARANCE = 0.0001;
const FEED_SEARCH_RADIUS = 1;
const FLOW = {
  heatFromBelow: 0.45,
  buoyancy: 0.75,
  maxRise: 1.4,
  diversionHeat: 0.1,
  diversionSpeed: 0.3,
  entrainment: 0.22,
  maxDrift: 0.4,
  plumeMixStart: 0.2,
  plumeMixRate: 30,
};
const AIR = {
  heatLoss: 0.95,
  gasLoss: 0.45,
  glowLoss: 3,
  minimumExchange: 0.2,
  exchangePerOpenSide: 0.38,
  ignitionHeat: 0.21,
  reactionRate: 4.5,
  minimumReactiveGas: 0.28,
  fullReactionGas: 0.55,
  reactionOxygenLimit: 0.7,
  oxygenPerReaction: 1.4,
  heatPerReaction: 2.05,
  glowPerReaction: 3.5,
  maxHeat: 3.2,
  maxGas: 1.8,
  maxGlow: 2,
  visibleGlow: 0.018,
};

function lateralVelocity(
  canDivert: boolean,
  beforeBlocked: boolean,
  afterBlocked: boolean,
  beforeHeat: number,
  afterHeat: number,
): number {
  if (canDivert && (beforeBlocked || afterBlocked)) {
    return beforeBlocked ? FLOW.diversionSpeed : -FLOW.diversionSpeed;
  }
  const gradient = (afterHeat - beforeHeat) * FLOW.entrainment;
  return Math.max(-FLOW.maxDrift, Math.min(FLOW.maxDrift, gradient));
}

function gasReaction(heat: number, gas: number, oxygen: number, dt: number): number {
  if (heat <= AIR.ignitionHeat || gas <= AIR.minimumReactiveGas) return 0;
  const blend = Math.min(
    1,
    (gas - AIR.minimumReactiveGas) / (AIR.fullReactionGas - AIR.minimumReactiveGas),
  );
  const availability = blend * blend * (3 - 2 * blend);
  return (
    availability *
    Math.min(gas, gas * dt * AIR.reactionRate * oxygen, oxygen * AIR.reactionOxygenLimit)
  );
}

function index(x: number, y: number, z: number): number {
  return x >= 0 && x < WIDTH && z >= 0 && z < WIDTH && y >= 0 && y < HEIGHT
    ? x + z * WIDTH + y * STRIDE
    : -1;
}

export interface FireCell {
  id: number;
  x: number;
  y: number;
  z: number;
  glow: number;
  rise: number;
  driftX: number;
  driftZ: number;
}

export class FireAir {
  private readonly solid = new Uint8Array(COUNT);
  private readonly obstacleStamp = new Uint8Array(COUNT);
  private readonly heatInput = new Float32Array(COUNT);
  private readonly gasInput = new Float32Array(COUNT);
  private readonly nearBurningSource = new Uint8Array(COUNT);
  private readonly sourceLayer = new Uint8Array(STRIDE);
  private heat = new Float32Array(COUNT);
  private nextHeat = new Float32Array(COUNT);
  private gas = new Float32Array(COUNT);
  private nextGas = new Float32Array(COUNT);
  private oxygenUsed = new Float32Array(COUNT);
  private nextOxygenUsed = new Float32Array(COUNT);
  private glow = new Float32Array(COUNT);
  private nextGlow = new Float32Array(COUNT);
  private readonly rise = new Float32Array(COUNT);
  private readonly driftX = new Float32Array(COUNT);
  private readonly driftZ = new Float32Array(COUNT);
  private readonly obstacles: { bounds: Box3; localBounds: Box3; toLocal: Matrix4 }[] = [];
  private staticObstacleCount = 0;
  private readonly feedOrigin = new Vector3();
  private readonly feedPreferred = new Vector3();
  private readonly feedCenter = new Vector3();
  private readonly feedRay = new Ray();
  private readonly localFeedRay = new Ray();
  private readonly feedHit = new Vector3();

  snapshot() {
    return {
      heat: this.heat.slice(),
      gas: this.gas.slice(),
      oxygenUsed: this.oxygenUsed.slice(),
      glow: this.glow.slice(),
      rise: this.rise.slice(),
      driftX: this.driftX.slice(),
      driftZ: this.driftZ.slice(),
    };
  }

  restore(snapshot: ReturnType<FireAir["snapshot"]>): void {
    this.heat.set(snapshot.heat);
    this.gas.set(snapshot.gas);
    this.oxygenUsed.set(snapshot.oxygenUsed);
    this.glow.set(snapshot.glow);
    this.rise.set(snapshot.rise);
    this.driftX.set(snapshot.driftX);
    this.driftZ.set(snapshot.driftZ);
  }

  beginObstacles(): void {
    this.solid.set(this.obstacleStamp);
    this.obstacles.length = this.staticObstacleCount;
  }

  clearObstacles(): void {
    this.solid.fill(0);
    this.obstacles.length = 0;
  }

  intersects(bounds: Box3): boolean {
    return (
      bounds.max.x > -EDGE &&
      bounds.min.x < EDGE &&
      bounds.max.z > -EDGE &&
      bounds.min.z < EDGE &&
      bounds.max.y > FLOOR &&
      bounds.min.y < FLOOR + HEIGHT * CELL
    );
  }

  keepObstacles(): void {
    this.obstacleStamp.set(this.solid);
    this.staticObstacleCount = this.obstacles.length;
  }

  block(bounds: Box3, localBounds: Box3, toLocal: Matrix4, point: Vector3): void {
    this.obstacles.push({ bounds, localBounds, toLocal });
    const minX = Math.max(0, Math.floor((bounds.min.x + EDGE) / CELL));
    const minZ = Math.max(0, Math.floor((bounds.min.z + EDGE) / CELL));
    const minY = Math.max(0, Math.floor((bounds.min.y - FLOOR) / CELL));
    const maxX = Math.min(WIDTH - 1, Math.floor((bounds.max.x + EDGE) / CELL));
    const maxZ = Math.min(WIDTH - 1, Math.floor((bounds.max.z + EDGE) / CELL));
    const maxY = Math.min(HEIGHT - 1, Math.floor((bounds.max.y - FLOOR) / CELL));
    for (let y = minY; y <= maxY; y++)
      for (let z = minZ; z <= maxZ; z++)
        for (let x = minX; x <= maxX; x++) {
          point.set((x + 0.5) * CELL - EDGE, FLOOR + (y + 0.5) * CELL, (z + 0.5) * CELL - EDGE);
          if (localBounds.containsPoint(point.applyMatrix4(toLocal)))
            this.solid[index(x, y, z)] = 1;
        }
  }

  private value(field: Float32Array, key: number): number {
    return key < 0 || this.solid[key] ? 0 : field[key];
  }

  private sample(field: Float32Array, x: number, y: number, z: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const dx = x - ix;
    const dy = y - iy;
    const dz = z - iz;
    let result = 0;
    for (let oy = 0; oy < 2; oy++)
      for (let oz = 0; oz < 2; oz++)
        for (let ox = 0; ox < 2; ox++) {
          const key = index(ix + ox, iy + oy, iz + oz);
          result +=
            this.value(field, key) * (ox ? dx : 1 - dx) * (oy ? dy : 1 - dy) * (oz ? dz : 1 - dz);
        }
    return result;
  }

  temperature(point: Vector3): number {
    return this.sample(
      this.heat,
      (point.x + EDGE) / CELL - 0.5,
      (point.y - FLOOR) / CELL - 0.5,
      (point.z + EDGE) / CELL - 0.5,
    );
  }

  private reachableFeedCell(normal: Vector3): boolean {
    const { feedRay, localFeedRay, feedOrigin, feedCenter, feedHit } = this;
    feedRay.origin.copy(feedOrigin);
    feedRay.direction.subVectors(feedCenter, feedOrigin);
    if (feedRay.direction.dot(normal) <= 0) return false;
    feedRay.direction.normalize();
    for (const { bounds, localBounds, toLocal } of this.obstacles) {
      if (feedRay.intersectBox(bounds, feedHit) === null) continue;
      localFeedRay.origin.copy(feedOrigin).applyMatrix4(toLocal);
      localFeedRay.direction.copy(feedCenter).applyMatrix4(toLocal).sub(localFeedRay.origin);
      const length = localFeedRay.direction.length();
      localFeedRay.direction.divideScalar(length);
      if (
        localBounds.containsPoint(localFeedRay.origin) ||
        (localFeedRay.intersectBox(localBounds, feedHit) !== null &&
          feedHit.distanceToSquared(localFeedRay.origin) < length * length)
      )
        return false;
    }
    return true;
  }

  private setFeedCenter(x: number, y: number, z: number): void {
    this.feedCenter.set((x + 0.5) * CELL - EDGE, FLOOR + (y + 0.5) * CELL, (z + 0.5) * CELL - EDGE);
  }

  feed(surface: Vector3, normal: Vector3, heat: number, gas: number): void {
    if (heat === 0 && gas === 0) return;
    // Start just outside the emitting face so it does not obstruct its own supply.
    this.feedOrigin.copy(surface).addScaledVector(normal, SURFACE_CLEARANCE);
    const point = this.feedPreferred.copy(surface).addScaledVector(normal, HEAT.gasFeedOffset);
    if (point.y < FLOOR - CELL) return;
    const x = Math.floor((point.x + EDGE) / CELL);
    const y = Math.max(0, Math.floor((point.y - FLOOR) / CELL));
    const z = Math.floor((point.z + EDGE) / CELL);
    const preferred = index(x, y, z);
    let destination = preferred;
    this.setFeedCenter(x, y, z);
    if (preferred < 0 || this.solid[preferred] || !this.reachableFeedCell(normal)) {
      destination = -1;
      // A cell can be open while the path to its center still crosses a thin log.
      let nearest = Infinity;
      for (let cy = y - FEED_SEARCH_RADIUS; cy <= y + FEED_SEARCH_RADIUS; cy++) {
        for (let cz = z - FEED_SEARCH_RADIUS; cz <= z + FEED_SEARCH_RADIUS; cz++) {
          for (let cx = x - FEED_SEARCH_RADIUS; cx <= x + FEED_SEARCH_RADIUS; cx++) {
            const candidate = index(cx, cy, cz);
            if (candidate < 0 || candidate === preferred || this.solid[candidate]) continue;
            this.setFeedCenter(cx, cy, cz);
            const distance = point.distanceToSquared(this.feedCenter);
            if (distance >= nearest || !this.reachableFeedCell(normal)) continue;
            nearest = distance;
            destination = candidate;
          }
        }
      }
    }
    if (destination < 0) return;
    this.heatInput[destination] += heat;
    this.gasInput[destination] += gas;
    if (heat > 0 && gas > 0) {
      const layer = Math.floor(destination / STRIDE);
      const cx = destination % WIDTH;
      const cz = Math.floor(destination / WIDTH) % WIDTH;
      for (let nz = Math.max(0, cz - 1); nz <= Math.min(WIDTH - 1, cz + 1); nz++)
        for (let nx = Math.max(0, cx - 1); nx <= Math.min(WIDTH - 1, cx + 1); nx++)
          this.nearBurningSource[index(nx, layer, nz)] = 1;
    }
  }

  step(dt: number): void {
    const flowScale = dt / CELL;
    this.sourceLayer.fill(0);
    for (let y = 0; y < HEIGHT; y++)
      for (let z = 0; z < WIDTH; z++)
        for (let x = 0; x < WIDTH; x++) {
          const i = index(x, y, z);
          const column = i % STRIDE;
          if (this.nearBurningSource[i]) this.sourceLayer[column] = y;
          if (this.solid[i]) {
            this.nextHeat[i] = this.nextGas[i] = this.nextGlow[i] = this.nextOxygenUsed[i] = 0;
            continue;
          }
          const left = index(x - 1, y, z);
          const right = index(x + 1, y, z);
          const front = index(x, y, z - 1);
          const back = index(x, y, z + 1);
          const below = index(x, y - 1, z);
          const above = index(x, y + 1, z);
          const trapped = above >= 0 && this.solid[above];
          const warm = this.heat[i] + this.value(this.heat, below) * FLOW.heatFromBelow;
          const rise = trapped ? 0 : Math.min(FLOW.maxRise, FLOW.buoyancy * Math.sqrt(warm));
          // Warm columns entrain nearby air. Solid ceilings divert it around the wood.
          const canDivert = Boolean(trapped) && warm > FLOW.diversionHeat;
          const vx = lateralVelocity(
            canDivert,
            this.solid[left] === 1,
            this.solid[right] === 1,
            this.value(this.heat, left),
            this.value(this.heat, right),
          );
          const vz = lateralVelocity(
            canDivert,
            this.solid[front] === 1,
            this.solid[back] === 1,
            this.value(this.heat, front),
            this.value(this.heat, back),
          );
          this.rise[i] = rise;
          this.driftX[i] = vx;
          this.driftZ[i] = vz;
          const sx = x - vx * flowScale;
          const sy = y - rise * flowScale;
          const sz = z - vz * flowScale;
          // The rising plume entrains cool air as it moves away from nearby fuel sources.
          const distance = Math.max(0, (y - this.sourceLayer[column]) * CELL - FLOW.plumeMixStart);
          const retained = 1 / (1 + FLOW.plumeMixRate * distance * rise * dt);
          const heat =
            this.sample(this.heat, sx, sy, sz) * retained * (1 - dt * AIR.heatLoss) +
            dt * this.heatInput[i];
          const gas =
            this.sample(this.gas, sx, sy, sz) * retained * (1 - dt * AIR.gasLoss) +
            dt * this.gasInput[i];
          const blocked =
            Number(this.solid[left] === 1) +
            Number(this.solid[right] === 1) +
            Number(this.solid[front] === 1) +
            Number(this.solid[back] === 1) +
            Number(y === 0 || this.solid[below] === 1) +
            Number(trapped);
          const exchange = AIR.minimumExchange + (6 - blocked) * AIR.exchangePerOpenSide;
          const used = this.sample(this.oxygenUsed, sx, sy, sz) * retained * (1 - dt * exchange);
          const oxygen = 1 - used;
          const reaction = gasReaction(heat, gas, oxygen, dt);
          this.nextHeat[i] = Math.min(AIR.maxHeat, heat + reaction * AIR.heatPerReaction);
          this.nextGas[i] = Math.min(AIR.maxGas, gas - reaction);
          this.nextOxygenUsed[i] = Math.min(1, used + reaction * AIR.oxygenPerReaction);
          this.nextGlow[i] = Math.min(
            AIR.maxGlow,
            this.sample(this.glow, sx, sy, sz) * retained * (1 - dt * AIR.glowLoss) +
              reaction * AIR.glowPerReaction,
          );
        }
    [this.heat, this.nextHeat] = [this.nextHeat, this.heat];
    [this.gas, this.nextGas] = [this.nextGas, this.gas];
    [this.oxygenUsed, this.nextOxygenUsed] = [this.nextOxygenUsed, this.oxygenUsed];
    [this.glow, this.nextGlow] = [this.nextGlow, this.glow];
    this.heatInput.fill(0);
    this.gasInput.fill(0);
    this.nearBurningSource.fill(0);
  }

  visibleCells(): FireCell[] {
    const cells: FireCell[] = [];
    for (let i = 0; i < COUNT; i++) {
      if (this.glow[i] < AIR.visibleGlow || this.solid[i]) continue;
      cells.push({
        id: i,
        x: ((i % WIDTH) + 0.5) * CELL - EDGE,
        y: (Math.floor(i / STRIDE) + 0.5) * CELL + FLOOR,
        z: ((Math.floor(i / WIDTH) % WIDTH) + 0.5) * CELL - EDGE,
        glow: this.glow[i],
        rise: this.rise[i],
        driftX: this.driftX[i],
        driftZ: this.driftZ[i],
      });
    }
    return cells;
  }
}
