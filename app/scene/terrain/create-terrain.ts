import * as THREE from "three";
import groundTextureUrl from "../../assets/terrain/textures/ground_basecolor.png?url";
import ashTextureUrl from "../../assets/terrain/textures/ash_basecolor.png?url";
import { makeTexture } from "../procedural-texture";
import { ASH_Y, FIRE, GROUND_Y, STONE_RING } from "../layout";
import type { StoneRing } from "./stones";

const GRAVEL_COUNT = 90;
const PIT_RADIUS = 1.18;

export function createTerrain(
  scene: THREE.Scene,
  anisotropy: number,
  random: () => number,
  invalidateShadows: () => void,
  onStonesReady: (stones: THREE.Group) => void,
) {
  let disposed = false;
  let loadedStones: StoneRing | null = null;
  const soil = makeTexture("soil");

  function loadSurfaceTexture(
    url: string,
    material: THREE.MeshStandardMaterial,
    repeat: number,
    color: string,
    readyMark: string,
    failureMessage: string,
  ): THREE.Texture {
    return new THREE.TextureLoader().load(
      url,
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(repeat, repeat);
        texture.anisotropy = anisotropy;
        material.map = texture;
        material.color.set(color);
        material.needsUpdate = true;
        performance.mark(readyMark);
      },
      undefined,
      (error) => console.warn(failureMessage, error),
    );
  }

  const groundMaterial = new THREE.MeshStandardMaterial({
    color: "#737264",
    map: soil,
    roughness: 1,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), groundMaterial);
  const groundTexture = loadSurfaceTexture(
    groundTextureUrl,
    groundMaterial,
    32,
    "#ffffff",
    "fireside-ground-ready",
    "Ground texture could not load; keeping procedural soil.",
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y;
  ground.receiveShadow = true;
  scene.add(ground);

  const pitMaterial = new THREE.MeshStandardMaterial({ color: "#29241d", roughness: 1 });
  const ashTexture = loadSurfaceTexture(
    ashTextureUrl,
    pitMaterial,
    2,
    "#bdb6ac",
    "fireside-ash-ready",
    "Ash texture could not load; keeping the dark fire bed.",
  );
  const pit = new THREE.Mesh(new THREE.CircleGeometry(PIT_RADIUS, 48), pitMaterial);
  pit.rotation.x = -Math.PI / 2;
  pit.position.set(FIRE.x, ASH_Y, FIRE.z);
  pit.receiveShadow = true;
  scene.add(pit);

  const rockGeometry = new THREE.IcosahedronGeometry(1, 1);
  const rockMaterial = new THREE.MeshStandardMaterial({
    color: "#6b6c65",
    roughness: 1,
    flatShading: true,
  });
  const fallbackRing = new THREE.Group();
  for (let i = 0; i < STONE_RING.count; i++) {
    const theta = (i / STONE_RING.count) * Math.PI * 2;
    const rock = new THREE.Mesh(rockGeometry, rockMaterial);
    const size = 0.22 + random() * 0.09;
    rock.position.set(
      FIRE.x + Math.cos(theta) * STONE_RING.radiusX,
      0.1,
      FIRE.z + Math.sin(theta) * STONE_RING.radiusZ,
    );
    rock.scale.set(size * 1.4, size * 0.85, size);
    rock.rotation.set(random(), random() * 6, random());
    rock.castShadow = rock.receiveShadow = true;
    fallbackRing.add(rock);
  }
  scene.add(fallbackRing);
  // Keep the first frame immediate; replace the ring after geometry and all PBR maps load.
  const stonesReady = import("./stones")
    .then(({ loadStoneRing }) => {
      if (disposed) return null;
      return loadStoneRing(FIRE, GROUND_Y);
    })
    .then((asset) => {
      if (!asset) return;
      if (disposed) {
        asset.dispose();
        return;
      }
      loadedStones = asset;
      scene.remove(fallbackRing);
      scene.add(asset.group);
      onStonesReady(asset.group);
      invalidateShadows();
      performance.mark("fireside-stones-ready");
    })
    .catch((error: unknown) => {
      console.warn("Stone model could not load; keeping the placeholder ring.", error);
    });
  const gravel = new THREE.InstancedMesh(rockGeometry, rockMaterial, GRAVEL_COUNT);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < GRAVEL_COUNT; i++) {
    const angle = random() * Math.PI * 2;
    const r = 2 + random() * 9;
    dummy.position.set(FIRE.x + Math.cos(angle) * r, -0.035, Math.sin(angle) * r);
    dummy.scale.setScalar(0.012 + random() * 0.043);
    dummy.rotation.set(random(), random(), random());
    dummy.updateMatrix();
    gravel.setMatrixAt(i, dummy.matrix);
  }
  scene.add(gravel);

  return {
    ready: stonesReady,
    get stones() {
      return loadedStones?.group ?? fallbackRing;
    },
    dispose() {
      disposed = true;
      if (loadedStones) {
        scene.remove(loadedStones.group);
        loadedStones.dispose();
      }
      groundTexture.dispose();
      ashTexture.dispose();
      soil.dispose();
    },
  };
}
