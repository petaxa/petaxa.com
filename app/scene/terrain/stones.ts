import * as THREE from "three";
import { STONE_RING } from "../layout";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import source from "../../assets/terrain/stones/namaqualand_boulders_01_1k.gltf?raw";
import geometryUrl from "../../assets/terrain/stones/namaqualand_boulders_01.bin?url";
import normalUrl from "../../assets/terrain/stones/textures/namaqualand_boulders_01_nor_gl_1k.jpg?url";
import colorUrl from "../../assets/terrain/stones/textures/namaqualand_boulders_01_diff_1k.jpg?url";
import armUrl from "../../assets/terrain/stones/textures/namaqualand_boulders_01_arm_1k.jpg?url";

export interface StoneRing {
  group: THREE.Group;
  dispose: () => void;
}

interface AssetManifest {
  buffers: { uri: string }[];
  images: { uri: string }[];
}

/** Resolve the glTF buffer and texture URLs through Vite. */
export async function loadStoneRing(center: THREE.Vector3, groundY: number): Promise<StoneRing> {
  const manifest = JSON.parse(source) as AssetManifest;
  const images: Record<string, string> = {
    "textures/namaqualand_boulders_01_nor_gl_1k.jpg": normalUrl,
    "textures/namaqualand_boulders_01_diff_1k.jpg": colorUrl,
    "textures/namaqualand_boulders_01_arm_1k.jpg": armUrl,
  };
  for (const buffer of manifest.buffers) buffer.uri = geometryUrl;
  for (const image of manifest.images) {
    const url = images[image.uri];
    if (!url) throw new Error(`Unresolved stone texture: ${image.uri}`);
    image.uri = url;
  }
  const gltf = await new GLTFLoader().parseAsync(JSON.stringify(manifest), "");
  const meshes: THREE.Mesh[] = [];
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    meshes.push(object);
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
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
  if (!meshes.length) {
    dispose();
    throw new Error("Stone glTF contains no meshes");
  }

  const group = new THREE.Group();
  group.name = "namaqualand-stone-ring";
  const box = new THREE.Box3();
  const meshCenter = new THREE.Vector3();
  const meshSize = new THREE.Vector3();
  for (let i = 0; i < STONE_RING.count; i++) {
    const template = meshes[i % meshes.length];
    template.geometry.computeBoundingBox();
    const bounds = template.geometry.boundingBox!;
    bounds.getCenter(meshCenter);
    bounds.getSize(meshSize);
    const normalization = 1 / Math.max(meshSize.x, meshSize.z, 0.001);
    const stone = new THREE.Mesh(template.geometry, template.material);
    stone.position.copy(meshCenter).multiplyScalar(-1);
    stone.castShadow = stone.receiveShadow = true;
    const normalized = new THREE.Group();
    normalized.add(stone);
    normalized.scale.setScalar(normalization);
    const instance = new THREE.Group();
    instance.add(normalized);
    const angle = (i / STONE_RING.count) * Math.PI * 2;
    const size = 0.6 + Math.sin(i * 8.3) * 0.035;
    instance.scale.set(size * 1.12, size * 0.78, size);
    // Align the long horizontal side with the ring so narrow sides do not leave gaps.
    const tangentRotation = -angle - (meshSize.x >= meshSize.z ? Math.PI / 2 : 0);
    instance.rotation.set(
      Math.sin(i * 2.4) * 0.06,
      tangentRotation + Math.sin(i * 1.7) * 0.1,
      Math.cos(i * 3.1) * 0.06,
    );
    instance.position.set(
      center.x + Math.cos(angle) * STONE_RING.radiusX,
      0,
      center.z + Math.sin(angle) * STONE_RING.radiusZ,
    );
    instance.updateMatrixWorld(true);
    box.setFromObject(instance);
    instance.position.y = groundY - box.min.y + 0.015;
    group.add(instance);
  }
  return { group, dispose };
}
