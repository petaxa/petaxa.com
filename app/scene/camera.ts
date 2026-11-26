import { MathUtils, PerspectiveCamera, Vector2, Vector3 } from "three";

const COMPACT_WIDTH = 700;
const EYE_HEIGHT = 2.1;
const LOOK_HEIGHT = 0.72;
const CLIP_NEAR = 0.1;
const CLIP_FAR = 100;
const LOOK_RESPONSE = 4;
const LOOK_RANGE_X = 0.75;
const LOOK_RANGE_Y = 0.33;
const COMPACT_VIEW = { distance: 6.8, verticalFov: 57, minHorizontalFov: 45 };
const WIDE_VIEW = { distance: 3.8, verticalFov: 47, minHorizontalFov: 66 };

function viewForViewport(width: number, height: number) {
  const { distance, verticalFov, minHorizontalFov } =
    width < COMPACT_WIDTH ? COMPACT_VIEW : WIDE_VIEW;
  const aspect = width / height;
  const minVerticalFov = MathUtils.radToDeg(
    2 * Math.atan(Math.tan(MathUtils.degToRad(minHorizontalFov) / 2) / aspect),
  );
  return { aspect, distance, fov: Math.max(verticalFov, minVerticalFov) };
}

export function createSceneCamera() {
  const camera = new PerspectiveCamera(WIDE_VIEW.verticalFov, 1, CLIP_NEAR, CLIP_FAR);
  const position = new Vector3(0, EYE_HEIGHT, WIDE_VIEW.distance);
  const target = new Vector2();
  const look = new Vector2();
  const neutral = new Vector2();
  const centerFrom = new Vector2();

  function applyLook(): void {
    camera.position.copy(position);
    camera.lookAt(look.x * LOOK_RANGE_X, LOOK_HEIGHT + look.y * LOOK_RANGE_Y, 0);
  }

  return {
    camera,
    resize(width: number, height: number) {
      const view = viewForViewport(width, height);
      camera.aspect = view.aspect;
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
      position.z = view.distance;
      applyLook();
      camera.updateMatrixWorld();
    },
    update(delta: number, interactive: boolean, centerProgress?: number) {
      if (centerProgress === undefined) {
        look.lerp(interactive ? target : neutral, 1 - Math.exp(-delta * LOOK_RESPONSE));
      } else {
        look.copy(centerFrom).multiplyScalar(1 - centerProgress);
      }
      applyLook();
    },
    startCentering() {
      centerFrom.copy(look);
      target.copy(neutral);
    },
    lookToward(pointer: Vector2) {
      target.copy(pointer);
    },
    freezeLook() {
      target.copy(look);
    },
    reset() {
      target.set(0, 0);
      look.set(0, 0);
    },
  };
}
