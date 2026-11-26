import { BoxGeometry, Group, Mesh, PerspectiveCamera, PointLight, Scene, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { Combustion } from "./combustion";
import { COMBUSTION_STEP, FUEL, HEAT, WOOD_PROFILES } from "./combustion-model";
import { createFireEffects } from "./effects";
import type { PhysicsLog } from "../firewood/physics";

const geometries: BoxGeometry[] = [];

function box(width: number, height: number, depth: number): Mesh {
  const geometry = new BoxGeometry(width, height, depth);
  geometries.push(geometry);
  return new Mesh(geometry);
}

function wood(size: "small" | "medium", x: number, y: number, z: number): PhysicsLog {
  const group = new Group();
  group.add(size === "small" ? box(0.74, 0.025, 0.028) : box(0.93, 0.1, 0.14));
  group.position.set(x, y, z);
  return { group, size };
}

function fireWithKindling() {
  const fire = new Combustion();
  const logs = [-0.2, -0.1, 0, 0.1, 0.2].map((z) => wood("small", 0, 0.02, z));
  for (const log of logs) fire.add(log, "top");
  return { fire, logs };
}

function advance(fire: Combustion, logs: PhysicsLog[], steps: number): void {
  for (let i = 0; i < steps; i++) fire.step(logs);
}

afterEach(() => {
  for (const geometry of geometries.splice(0)) geometry.dispose();
});

describe("local fire propagation", () => {
  it("keeps a fresh fire starter lit outside the air grid and ignites nearby wood after placement", () => {
    const fire = new Combustion();
    const kindling = wood("small", 0, 1, 3);
    const overhead = wood("medium", 0, 0.24, 0);
    const logs = [kindling, overhead];
    fire.add(kindling, "held");
    advance(fire, logs, 120);
    expect(fire.patches(kindling.group).some((patch) => patch.burning && patch.fuel < 1)).toBe(
      true,
    );
    expect(fire.cells).toHaveLength(0);

    fire.releaseStarter();
    kindling.group.position.set(0, 0.03, 0);
    advance(fire, logs, 120);
    expect(fire.patches(overhead.group).some((patch) => patch.burning)).toBe(true);

    fire.reset(new Group(), []);
    expect(fire.patches(kindling.group)).toHaveLength(0);
    expect(fire.cells).toHaveLength(0);
    expect(fire.power).toBe(0);
  });

  it("resumes ordinary cooling once a starter is released outside the air grid", () => {
    const fire = new Combustion();
    const starter = wood("small", 0, 1, 3);
    fire.add(starter, "held");
    advance(fire, [starter], 30);
    expect(fire.patches(starter.group).every((patch) => patch.burning)).toBe(true);

    fire.releaseStarter();
    advance(fire, [starter], 30);
    expect(fire.patches(starter.group).every((patch) => !patch.burning)).toBe(true);
  });

  it("restores combustion on cancellation and releases the discarded starter's scorch mesh", () => {
    const { fire, logs } = fireWithKindling();
    const scene = new Scene();
    const effects = createFireEffects(
      scene,
      new PerspectiveCamera(),
      new PointLight(),
      fire,
      { logs, isFading: () => false },
      () => 0.5,
      false,
    );
    try {
      advance(fire, logs, 40);
      const reference = fire.snapshot();
      const survivor = logs[0];
      const fuel = fire.patches(survivor.group).map((patch) => patch.fuel);
      const sample = new Vector3(0, 0.24, 0);
      const temperature = fire.air.temperature(sample);
      effects.beginCarry();

      const starter = wood("small", 0, 1, 3);
      const mesh = starter.group.children[0] as Mesh;
      const { geometry, material } = mesh;
      logs.push(starter);
      effects.lightHeldStarter(starter);
      for (let i = 0; i < 30; i++)
        effects.update(i * COMBUSTION_STEP, COMBUSTION_STEP, false, true);
      expect(mesh.geometry).not.toBe(geometry);
      expect(mesh.material).not.toBe(material);
      expect(fire.patches(survivor.group).map((patch) => patch.fuel)).not.toEqual(fuel);

      logs.pop();
      effects.cancelCarry();
      expect(mesh.geometry).toBe(geometry);
      expect(mesh.material).toBe(material);
      expect(fire.heldStarter).toBeUndefined();
      expect(fire.patches(starter.group)).toHaveLength(0);
      expect(fire.patches(survivor.group).map((patch) => patch.fuel)).toEqual(fuel);
      expect(fire.air.temperature(sample)).toBe(temperature);
      expect(fire.cells).toEqual(reference.cells);
      expect(fire.power).toBe(reference.power);

      advance(fire, logs, 10);
      const resumed = fire.snapshot();
      fire.restore(reference);
      advance(fire, logs, 10);
      expect(fire.snapshot()).toEqual(resumed);
    } finally {
      effects.dispose();
    }
  });

  it("ignites the underside of a log above the fire before its top or a log to the side", () => {
    const { fire, logs } = fireWithKindling();
    const overhead = wood("medium", 0, 0.28, 0);
    const offToTheSide = wood("medium", 1.1, 0.28, 0);
    logs.push(overhead, offToTheSide);

    advance(fire, logs, 1);
    expect(fire.patches(overhead.group).every((patch) => !patch.burning)).toBe(true);
    advance(fire, logs, 35);
    const burning = fire.patches(overhead.group).filter((patch) => patch.burning);
    expect(burning.length).toBeGreaterThan(0);
    expect(burning.every((patch) => patch.normal.y < -0.9 && patch.fuel < 1)).toBe(true);
    expect(fire.patches(offToTheSide.group).some((patch) => patch.burning)).toBe(false);
    advance(fire, logs, 45);
    expect(fire.cells.some((cell) => cell.y > 0.3 && cell.rise > 0)).toBe(true);
  });

  it("ramps the air feed from a newly ignited surface", () => {
    const { fire, logs } = fireWithKindling();
    const overhead = wood("medium", 0, 0.28, 0);
    logs.push(overhead);
    const feeds = new Map<string, { heat: number; gas: number }>();
    const key = ({ x, y, z }: Vector3) => `${x},${y},${z}`;
    const feed = fire.air.feed.bind(fire.air);
    vi.spyOn(fire.air, "feed").mockImplementation((point, normal, heat, gas) => {
      feeds.set(key(point), { heat, gas });
      feed(point, normal, heat, gas);
    });

    for (let step = 0; step < 36; step++) {
      advance(fire, logs, 1);
      if (fire.patches(overhead.group).some((patch) => patch.burning)) break;
    }
    const patch = fire.patches(overhead.group).find((patch) => patch.burning);
    if (!patch) throw new Error("The overhead log did not ignite");
    const destination = key(patch.position);
    const { power } = WOOD_PROFILES.medium;
    for (const [steps, progress] of [
      [0, 0],
      [15, 1 / 3],
      [30, 1],
    ]) {
      advance(fire, logs, steps);
      const supply = feeds.get(destination);
      const gas = (patch.temperature - HEAT.pyrolysis) * power;
      expect(patch.burning).toBe(true);
      expect(supply?.heat).toBeCloseTo(FUEL.airHeat * power * progress);
      expect(supply?.gas).toBeCloseTo(
        gas * (FUEL.heatedGas + (FUEL.burningGas - FUEL.heatedGas) * progress),
      );
    }
  });

  it("heats a moved log using its new pose and keeps its scorching if moved away again", () => {
    const { fire, logs } = fireWithKindling();
    const moved = wood("medium", 2.3, 0.28, 0);
    logs.push(moved);
    advance(fire, logs, 45);
    expect(fire.patches(moved.group).every((patch) => patch.char === 0)).toBe(true);

    moved.group.position.x = 0;
    advance(fire, logs, 60);
    const amount = Math.max(...fire.patches(moved.group).map((patch) => patch.char));
    expect(amount).toBeGreaterThan(0);

    moved.group.position.x = 2.3;
    advance(fire, logs, 100);
    expect(fire.patches(moved.group).every((patch) => !patch.burning)).toBe(true);
    expect(Math.max(...fire.patches(moved.group).map((patch) => patch.char))).toBe(amount);
  });

  it("reduces heat transfer when a solid surface separates kindling and the receiver", () => {
    const measure = (shielded: boolean) => {
      const { fire, logs } = fireWithKindling();
      const receiver = wood("medium", 0, 0.7, 0);
      logs.push(receiver);
      if (shielded) {
        const stones = new Group();
        const shield = box(1.4, 0.2, 1.1);
        shield.position.y = 0.4;
        stones.add(shield);
        fire.setStones(stones);
      }
      advance(fire, logs, 75);
      return Math.max(...fire.patches(receiver.group).map((patch) => patch.temperature));
    };

    const exposed = measure(false);
    expect(exposed).toBeGreaterThan(0.25);
    expect(measure(true)).toBeLessThan(exposed * 0.5);
  });
});
