import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { FirewoodSize } from "./model";

export const STEP = 1 / 120;
const SCALE = 1.1 / 0.36;
// kg/m³ converted to kg/scene-unit³; gravity uses the same length conversion.
const WOOD_DENSITY = 550 / SCALE ** 3;
export interface PhysicsLog {
  group: THREE.Group;
  size: FirewoodSize;
  initiallyFixed?: boolean;
}
interface Entry {
  group: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

/** Work in the exact centered, glTF-transformed coordinate frame of the visible mesh. */
export function logCollider(group: THREE.Group, size: FirewoodSize): RAPIER.ColliderDesc {
  const mesh = group.children[0] as THREE.Mesh;
  mesh.updateMatrix();
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrix);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  let descriptor: RAPIER.ColliderDesc;
  if (size === "small") {
    const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const center = bounds.getCenter(new THREE.Vector3());
    descriptor = RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(
      center.x,
      center.y,
      center.z,
    );
  } else {
    // A convex envelope removes cracks, bark concavities and all triangle-mesh
    // contacts. The source has at most 699 vertices (including UV duplicates).
    const positions = geometry.getAttribute("position");
    const points: number[] = [];
    const unique = new Set<string>();
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i),
        y = positions.getY(i),
        z = positions.getZ(i);
      const key = `${x},${y},${z}`;
      if (!unique.has(key)) {
        unique.add(key);
        points.push(x, y, z);
      }
    }
    const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(points));
    if (!hull) {
      geometry.dispose();
      throw new Error(`Cannot construct ${size} firewood hull`);
    }
    descriptor = hull;
  }
  geometry.dispose();
  return descriptor
    .setDensity(WOOD_DENSITY)
    .setFriction(0.85)
    .setRestitution(0)
    .setContactSkin(0.001);
}

export class FirewoodPhysics {
  world: RAPIER.World;
  readonly entries: Entry[] = [];
  private readonly initialSnapshot: Uint8Array;
  private readonly initialCount: number;
  private accumulator = 0;
  private carry: { entry: Entry; snapshot: Uint8Array } | null = null;

  static async create(
    logs: PhysicsLog[],
    stones: THREE.Group,
    groundY: number,
  ): Promise<FirewoodPhysics> {
    await RAPIER.init();
    return new FirewoodPhysics(logs, stones, groundY);
  }

  private constructor(
    logs: PhysicsLog[],
    stones: THREE.Group,
    private readonly groundY: number,
  ) {
    this.world = new RAPIER.World({ x: 0, y: -9.81 * SCALE, z: 0 });
    try {
      this.world.timestep = STEP;
      this.world.lengthUnit = SCALE;
      this.world.numSolverIterations = 8;
      this.world.integrationParameters.normalizedAllowedLinearError = 0.0001;
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(50, 0.5, 50)
          .setTranslation(0, groundY - 0.5, 0)
          .setFriction(0.9),
      );
      stones.updateMatrixWorld(true);
      stones.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.computeBoundingBox();
        const bounds = object.geometry.boundingBox!;
        const center = bounds.getCenter(new THREE.Vector3()).applyMatrix4(object.matrixWorld);
        const scale = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        object.matrixWorld.decompose(new THREE.Vector3(), rotation, scale);
        const half = bounds.getSize(new THREE.Vector3()).multiply(scale).multiplyScalar(0.5);
        // Oriented bounds: a deliberately low-cost, conservative stone approximation.
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(Math.abs(half.x), Math.abs(half.y), Math.abs(half.z))
            .setTranslation(center.x, center.y, center.z)
            .setRotation(rotation)
            .setFriction(0.9),
        );
      });
      for (const log of logs) this.addLog(log);
      this.initialSnapshot = this.world.takeSnapshot();
      this.initialCount = this.entries.length;
    } catch (error) {
      this.world.free();
      throw error;
    }
  }

  addLog({ group, size, initiallyFixed }: PhysicsLog): void {
    const descriptor = (
      initiallyFixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()
    )
      .setCcdEnabled(true)
      .setSoftCcdPrediction(0.02)
      .setLinearDamping(0.35)
      .setAngularDamping(1.4)
      .setCanSleep(true);
    const shape = logCollider(group, size);
    const body = this.world.createRigidBody(
      descriptor
        .setTranslation(group.position.x, group.position.y, group.position.z)
        .setRotation(group.quaternion),
    );
    const collider = this.world.createCollider(shape, body);
    this.entries.push({ group, body, collider });
  }

  pickUp(index: number): boolean {
    const entry = this.entries[index];
    if (this.carry || !entry) return false;
    this.carry = { entry, snapshot: this.world.takeSnapshot() };
    entry.body.setEnabled(false);
    // Wake supported sleepers when removing their support.
    this.entries.forEach((entry) => entry.body.wakeUp());
    return true;
  }
  release(replacement?: PhysicsLog): void {
    if (!this.carry) return;
    if (replacement) this.addLog(replacement);
    const { body, collider, group } = this.carry.entry;
    const lowestPoint = new THREE.Box3().setFromObject(group, true).min.y;
    group.position.y += Math.max(0, this.groundY + 0.002 - lowestPoint);
    // Carry can pass through obstacles. Start the fall above any overlapping solid.
    const localOffset = collider.translationWrtParent();
    const offset = localOffset
      ? new THREE.Vector3().copy(localOffset).applyQuaternion(group.quaternion)
      : new THREE.Vector3();
    const position = new THREE.Vector3();
    const shape = collider.shape;
    let overlapping: boolean;
    do {
      overlapping = false;
      position.copy(group.position).add(offset);
      this.world.colliders.forEach((obstacle) => {
        if (!overlapping && obstacle.handle !== collider.handle && obstacle.isEnabled()) {
          overlapping = obstacle.intersectsShape(shape, position, group.quaternion);
        }
      });
      if (overlapping) group.position.y += 0.05;
    } while (overlapping);
    body.setTranslation(group.position, true);
    body.setRotation(group.quaternion, true);
    if (!body.isDynamic()) body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    body.setEnabled(true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.carry = null;
  }
  cancel(): void {
    if (!this.carry) return;
    // Roll the whole arrangement back: a neighbor cannot occupy the return
    // position. Also restores velocities, sleep, contacts and body types coherently.
    this.restore(this.carry.snapshot, this.entries.length);
  }
  removeLastLog(): void {
    const entry = this.entries.pop();
    if (entry) this.world.removeRigidBody(entry.body);
  }
  reset(): void {
    this.restore(this.initialSnapshot, this.initialCount);
  }
  private restore(snapshot: Uint8Array, count: number): void {
    const restored = RAPIER.World.restoreSnapshot(snapshot);
    this.world.free();
    this.world = restored;
    this.entries.length = count;
    for (const entry of this.entries) {
      entry.body = this.world.getRigidBody(entry.body.handle);
      entry.collider = this.world.getCollider(entry.collider.handle);
    }
    this.carry = null;
    this.accumulator = 0;
    this.sync();
  }
  update(delta: number): boolean {
    this.accumulator += Math.min(Math.max(Number.isFinite(delta) ? delta : 0, 0), 0.05);
    let moved = false;
    while (this.accumulator >= STEP) {
      moved ||= this.entries.some(
        ({ body }) => body.isDynamic() && body.isEnabled() && !body.isSleeping(),
      );
      this.world.step();
      this.accumulator -= STEP;
    }
    this.sync();
    return moved;
  }
  private sync(): void {
    for (const entry of this.entries) {
      if (entry === this.carry?.entry) continue;
      const { group, body } = entry;
      group.position.copy(body.translation());
      group.quaternion.copy(body.rotation());
    }
  }
  dispose(): void {
    this.carry = null;
    this.world.free();
  }
}
