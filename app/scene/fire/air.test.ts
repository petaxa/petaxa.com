import { Box3, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vite-plus/test";
import { COMBUSTION_STEP } from "./combustion-model";
import { FireAir } from "./air";

it("requires enough gas to sustain a flame in hot air and ramps into full reaction", () => {
  const glow = (gas: number) => {
    const air = new FireAir();
    air.feed(new Vector3(0.1, 0.04, 0.1), new Vector3(0, 1, 0), 12, gas / COMBUSTION_STEP);
    air.step(COMBUSTION_STEP);
    return air.visibleCells()[0]?.glow ?? 0;
  };

  expect(glow(0.27)).toBe(0);
  expect(glow(0.415)).toBeCloseTo(0.415 * 4.5 * COMBUSTION_STEP * 3.5 * 0.5);
  expect(glow(0.55)).toBeCloseTo(0.55 * 4.5 * COMBUSTION_STEP * 3.5);
});

it.each([0.04, 0.84])("dilutes a strongly fueled plume above a source at %s", (sourceY) => {
  const air = new FireAir();
  const up = new Vector3(0, 1, 0);
  const sources = [-0.1, 0.1, 0.3].flatMap((x) =>
    [-0.1, 0.1, 0.3].map((z) => new Vector3(x, sourceY, z)),
  );
  let peakHeight = 0;
  for (let step = 0; step < 16 / COMBUSTION_STEP; step++) {
    for (const source of sources) air.feed(source, up, 24, 48);
    air.step(COMBUSTION_STEP);
    peakHeight = Math.max(peakHeight, ...air.visibleCells().map(({ y }) => y - sourceY));
  }

  expect(peakHeight).toBeLessThan(2.2);
  expect(air.visibleCells().some(({ y, glow }) => y > sourceY + 0.6 && glow > 0.1)).toBe(true);
});

describe("surface gas and heat supply", () => {
  it.each([0.18, 0.3])("routes around an obstacle with its top at %s", (obstacleTop) => {
    const air = new FireAir();
    const obstacle = new Box3(new Vector3(0.06, 0.09, -0.3), new Vector3(0.14, obstacleTop, 0.5));
    air.block(obstacle, obstacle, new Matrix4(), new Vector3());

    air.feed(new Vector3(0.1, 0.04, 0.1), new Vector3(0, 1, 0), 12, 2);
    air.step(COMBUSTION_STEP);

    expect(air.temperature(new Vector3(0.1, 0.24, 0.1))).toBeCloseTo(0);
    expect(air.temperature(new Vector3(0.1, 0.44, 0.1))).toBeCloseTo(0);
    const left = air.temperature(new Vector3(-0.1, 0.24, 0.1));
    const right = air.temperature(new Vector3(0.3, 0.24, 0.1));
    expect(left + right).toBeGreaterThan(0.8);
  });
});
