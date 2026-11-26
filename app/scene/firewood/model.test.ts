import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

interface Manifest {
  nodes: { mesh?: number; extras?: { firewood_size?: string } }[];
  meshes: {
    primitives: { material: number; indices: number; attributes: { POSITION: number } }[];
  }[];
  accessors: { count: number; min: number[]; max: number[] }[];
  materials: unknown[];
  images: unknown[];
  extensionsRequired?: string[];
}

const bytes = readFileSync(new URL("../../assets/firewood/firewood-set.glb", import.meta.url));
const length = bytes.readUInt32LE(12);
const manifest = JSON.parse(bytes.toString("utf8", 20, 20 + length)) as Manifest;
const models = Object.fromEntries(
  manifest.nodes
    .filter((node) => node.extras?.firewood_size && node.mesh !== undefined)
    .map((node) => {
      const primitive = manifest.meshes[node.mesh!].primitives[0];
      const positions = manifest.accessors[primitive.attributes.POSITION];
      return [
        node.extras!.firewood_size!,
        {
          length: positions.max[0] - positions.min[0],
          // glTF Y is the vertical axis, corresponding to Blender Z.
          thickness: positions.max[1] - positions.min[1],
          triangles: manifest.accessors[primitive.indices].count / 3,
        },
      ];
    }),
);

describe("delivered firewood asset", () => {
  it("preserves chopstick-thick small wood and distinct medium/large proportions", () => {
    expect(Object.keys(models).sort()).toEqual(["large", "medium", "small"]);
    expect(models.small.thickness).toBeGreaterThan(0.006);
    expect(models.small.thickness).toBeLessThan(0.012);
    expect(models.medium.thickness).toBeGreaterThan(models.small.thickness * 3);
    expect(models.large.thickness).toBeGreaterThan(models.medium.thickness * 2);
    expect(models.small.length).toBeGreaterThan(0.22);
    expect(models.small.length).toBeLessThan(0.26);
    expect(models.medium.length).toBeGreaterThan(0.28);
    expect(models.medium.length).toBeLessThan(0.32);
    expect(models.large.length).toBeCloseTo(0.36, 3);
  });

  it("shares a single atlas without multiplying download size by three", () => {
    expect(manifest.meshes).toHaveLength(3);
    expect(manifest.materials).toHaveLength(1);
    expect(manifest.images).toHaveLength(3);
    expect(manifest.meshes.every((mesh) => mesh.primitives.length === 1)).toBe(true);
    expect(manifest.meshes.every((mesh) => mesh.primitives[0].material === 0)).toBe(true);
    expect(bytes.length).toBeLessThan(1_700_000);
    expect(models.small.triangles).toBeLessThan(180);
    expect(models.medium.triangles).toBeLessThan(500);
    expect(models.large.triangles).toBeLessThan(1_200);
    expect(manifest.extensionsRequired ?? []).toEqual([]);
  });
});
