import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import modelUrl from "../../assets/firewood/firewood-set.glb?url";

export type FirewoodSize = "small" | "medium" | "large";

export interface FirewoodAsset {
  createMesh: (size: FirewoodSize) => THREE.Mesh;
  dispose: () => void;
}

/** Three distinct geometries, one atlas, and one common physical scale. */
export async function loadFirewood(anisotropy: number): Promise<FirewoodAsset> {
  const { scene } = await new GLTFLoader().loadAsync(modelUrl);
  const meshes: THREE.Mesh[] = [];
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    meshes.push(object);
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) {
          textures.add(value);
          value.anisotropy = anisotropy;
        }
      }
    }
  });

  function dispose(): void {
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    textures.forEach((texture) => {
      texture.dispose();
      if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap)
        texture.image.close();
    });
  }
  const sizes: FirewoodSize[] = ["small", "medium", "large"];
  const templates = new Map<FirewoodSize, THREE.Mesh>();
  for (const mesh of meshes) {
    const size: unknown = mesh.userData.firewood_size;
    if (size === "small" || size === "medium" || size === "large") templates.set(size, mesh);
  }
  const source = templates.get("large");
  if (
    meshes.length !== 3 ||
    !sizes.every((size) => templates.has(size)) ||
    !source ||
    !(source.material instanceof THREE.MeshStandardMaterial)
  ) {
    dispose();
    throw new Error("Firewood GLB must contain small, medium and large meshes");
  }

  const normalized = new Map<FirewoodSize, THREE.BufferGeometry>();
  for (const size of sizes) {
    const template = templates.get(size)!;
    const geometry = template.geometry.clone().applyMatrix4(template.matrixWorld);
    geometries.add(geometry);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    if (!(bounds.max.x > bounds.min.x)) {
      dispose();
      throw new Error(`Firewood ${size} has no usable length`);
    }
    const center = bounds.getCenter(new THREE.Vector3());
    geometry.translate(-center.x, -center.y, -center.z);
    // The accepted 36cm large log is 1.1 scene units. Apply this same factor
    // to all sizes; normalizing each separately would erase their differences.
    geometry.scale(1.1 / 0.36, 1.1 / 0.36, 1.1 / 0.36);
    normalized.set(size, geometry);
  }

  return {
    createMesh(size) {
      const mesh = new THREE.Mesh(normalized.get(size)!, source.material);
      mesh.name = `split-firewood-${size}`;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    },
    dispose,
  };
}
