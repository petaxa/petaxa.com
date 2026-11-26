import * as THREE from "three";
import { createFirewoodPicker } from "./picking";
import type { Experience } from "../../experience";
import type { createSceneFirewood } from "./create-firewood";
import type { createSceneCamera } from "../camera";
import { FIRE, GROUND_Y } from "../layout";

const PICKUP_MS = 200;
const CARRY_DISTANCE = 0.65;
const MIN_CARRY_DEPTH = 0.5;
const KINDLING_CARRY_DEPTH = 1.5;
const CARRY_GROUND_GAP = 0.015;
const TURN_PER_PIXEL = 0.004;
const MAX_WHEEL_TURN = 0.5;
const PIXELS_PER_WHEEL_LINE = 16;
const KEYBOARD_POINTER_STEP = 0.08;
const KEYBOARD_POINTER_LIMIT = 0.9;
const MAX_CARRY_PITCH = THREE.MathUtils.degToRad(89);
const AXIS_EPSILON = 1e-12;
const FIRE_DROP_RADIUS = 0.85;
const FIRE_DROP_CENTER_Y = 0.55;
const UP = new THREE.Vector3(0, 1, 0);

function pointerCoordinates(
  point: { x: number; y: number },
  rect: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">,
) {
  return {
    x: ((point.x - rect.left) / rect.width) * 2 - 1,
    y: -((point.y - rect.top) / rect.height) * 2 + 1,
  };
}

function pickupWeight(elapsed: number): number {
  return (1 - Math.min(elapsed / PICKUP_MS, 1)) ** 3;
}

function wheelRotation(
  event: Pick<WheelEvent, "deltaMode" | "deltaY" | "deltaX" | "shiftKey">,
  pageHeight: number,
): number {
  const unit =
    event.deltaMode === 1 ? PIXELS_PER_WHEEL_LINE : event.deltaMode === 2 ? pageHeight : 1;
  // Some browsers report Shift+wheel as horizontal scrolling.
  const delta = event.shiftKey ? event.deltaY || event.deltaX : event.deltaY;
  return THREE.MathUtils.clamp(delta * unit * TURN_PER_PIXEL, -MAX_WHEEL_TURN, MAX_WHEEL_TURN);
}

export function createFirewoodControls(
  canvas: HTMLCanvasElement,
  experience: Experience,
  view: ReturnType<typeof createSceneCamera>,
  wood: ReturnType<typeof createSceneFirewood>,
  announce: (text: string) => void,
  invalidateShadows: () => void,
  fire: { beginCarry: () => void; commitCarry: () => void },
) {
  const { camera } = view;
  const { logs } = wood;
  const pointer = new THREE.Vector2(0.4, 0.3);
  const mousePosition = new THREE.Vector2();
  let pointerFromMouse = false;
  let reduced = false;
  let hovered = -1;
  const raycaster = new THREE.Raycaster();
  const pickLog = createFirewoodPicker(logs);
  const carryPlane = new THREE.Plane();
  const carryPoint = new THREE.Vector3();
  const pickupOffset = new THREE.Vector3();
  const carryBounds = new THREE.Box3();
  const logDirection = new THREE.Vector3();
  const pitchAxis = new THREE.Vector3();
  let carryDepth = 0;
  let carryMinY = GROUND_Y;
  let pickedUpAt = 0;
  const hitPoint = new THREE.Vector3();
  const fireDropZone = new THREE.Sphere(
    new THREE.Vector3(FIRE.x, FIRE_DROP_CENTER_Y, FIRE.z),
    FIRE_DROP_RADIUS,
  );
  function syncRay(): void {
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
  }
  function carryTarget(): THREE.Vector3 | null {
    syncRay();
    camera.getWorldDirection(carryPlane.normal);
    carryPoint.copy(camera.position).addScaledVector(carryPlane.normal, carryDepth);
    carryPlane.setFromNormalAndCoplanarPoint(carryPlane.normal, carryPoint);
    const ray = raycaster.ray;
    const hit = ray.intersectPlane(carryPlane, hitPoint);
    // Near the bottom of the screen, bring the wood forward along the same ray
    // so it stays above the ground and still lines up with the cursor.
    if (hit && hit.y < carryMinY && ray.direction.y < 0)
      return ray.at((carryMinY - ray.origin.y) / ray.direction.y, hitPoint);
    return hit;
  }
  function updateCarry(group: THREE.Group, settle = false): void {
    const target = carryTarget();
    if (!target) return;
    // Ease out the initial pickup offset. Pointer movement itself is never eased.
    const offset = settle || reduced ? 0 : pickupWeight(performance.now() - pickedUpAt);
    target.addScaledVector(pickupOffset, offset);
    if (!group.position.equals(target)) {
      group.position.copy(target);
      invalidateShadows();
    }
  }
  function updateCarryClearance(group: THREE.Group): void {
    const lowestPoint = carryBounds.setFromObject(group, true).min.y;
    carryMinY = GROUND_Y + (group.position.y - lowestPoint) + CARRY_GROUND_GAP;
  }
  function findLog(): number {
    syncRay();
    return pickLog(raycaster);
  }
  function projectMouse(): void {
    const rect = canvas.getBoundingClientRect();
    const { x, y } = pointerCoordinates(mousePosition, rect);
    pointer.set(x, y);
  }
  function updatePointer(event: MouseEvent): void {
    pointerFromMouse = true;
    mousePosition.set(event.clientX, event.clientY);
    projectMouse();
  }
  function onMove(event: PointerEvent): void {
    updatePointer(event);
    if (experience.mode !== "landscape") return;
    if (experience.heldLog === null) view.lookToward(pointer);
  }
  function pickUp(index: number, fromKeyboard = false, depth?: number): boolean {
    if (experience.heldLog !== null || !wood.pickUp(index)) return false;
    if (!experience.pickUp(index)) {
      wood.cancel();
      return false;
    }
    fire.beginCarry();
    view.freezeLook();
    const group = logs[index].group;
    wood.replenish(index, reduced);
    updateCarryClearance(group);
    camera.updateMatrixWorld();
    if (fromKeyboard) {
      pointerFromMouse = false;
      const projected = carryPoint.copy(group.position).project(camera);
      pointer.set(projected.x, projected.y);
    }
    carryDepth =
      depth ??
      Math.max(
        MIN_CARRY_DEPTH,
        -carryPoint.copy(group.position).applyMatrix4(camera.matrixWorldInverse).z - CARRY_DISTANCE,
      );
    const target = carryTarget();
    pickupOffset.copy(group.position).sub(target ?? group.position);
    pickedUpAt = performance.now();
    canvas.classList.add("is-holding");
    return true;
  }
  function releaseLog(): void {
    const index = experience.release();
    if (index === null) return;
    const log = logs[index];
    updateCarry(log.group, true);
    // Resolve depth at the moment of release so aiming at the fire reaches the pit.
    if (raycaster.ray.intersectsSphere(fireDropZone)) {
      raycaster.ray.closestPointToPoint(fireDropZone.center, log.group.position);
    }
    wood.release(index);
    fire.commitCarry();
    const distance = Math.hypot(log.group.position.x - FIRE.x, log.group.position.z - FIRE.z);
    if (distance < FIRE_DROP_RADIUS) {
      announce("薪を火にくべました。");
    } else {
      announce("薪を地面に置きました。");
    }
    canvas.classList.remove("is-holding");
  }
  function onClick(event: MouseEvent): void {
    if (experience.mode !== "landscape" || event.button !== 0) return;
    updatePointer(event);
    if (experience.heldLog !== null) {
      releaseLog();
      return;
    }
    const index = findLog();
    if (index < 0 || !pickUp(index)) return;
    announce("薪を持ちました。スクロールで回転、Shiftとスクロールで傾け、クリックで離します。");
  }
  function onWheel(event: WheelEvent): void {
    const index = experience.heldLog;
    if (experience.mode !== "landscape" || index === null || event.ctrlKey) return;
    event.preventDefault();
    const turn = wheelRotation(event, canvas.clientHeight);
    if (turn === 0) return;
    const group = logs[index].group;
    if (event.shiftKey) {
      // Firewood extends along local X. Tip it around a horizontal axis across its grain.
      logDirection.set(1, 0, 0).applyQuaternion(group.quaternion);
      const pitch = Math.asin(THREE.MathUtils.clamp(logDirection.y, -1, 1));
      const limit = Math.max(Math.abs(pitch), MAX_CARRY_PITCH);
      const nextPitch = THREE.MathUtils.clamp(pitch - turn, -limit, limit);
      pitchAxis.crossVectors(UP, logDirection);
      if (pitchAxis.lengthSq() < AXIS_EPSILON) {
        pitchAxis.set(0, 0, -1).applyQuaternion(group.quaternion);
        pitchAxis.y = 0;
      }
      group.rotateOnWorldAxis(pitchAxis.normalize(), pitch - nextPitch);
      updateCarryClearance(group);
    } else {
      group.rotateOnWorldAxis(UP, turn);
    }
    invalidateShadows();
  }
  function onKey(event: KeyboardEvent): void {
    if (experience.mode !== "landscape" || event.target !== canvas) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (experience.heldLog !== null) releaseLog();
      else {
        const aimed = findLog();
        const index = aimed >= 0 ? aimed : wood.availableStock();
        if (index >= 0 && pickUp(index, true))
          announce("薪を持ちました。矢印キーで置く場所を動かし、Enterで離します。");
      }
    }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      pointerFromMouse = false;
      const x =
        event.key === "ArrowLeft"
          ? -KEYBOARD_POINTER_STEP
          : event.key === "ArrowRight"
            ? KEYBOARD_POINTER_STEP
            : 0;
      const y =
        event.key === "ArrowUp"
          ? KEYBOARD_POINTER_STEP
          : event.key === "ArrowDown"
            ? -KEYBOARD_POINTER_STEP
            : 0;
      pointer.x = THREE.MathUtils.clamp(
        pointer.x + x,
        -KEYBOARD_POINTER_LIMIT,
        KEYBOARD_POINTER_LIMIT,
      );
      pointer.y = THREE.MathUtils.clamp(
        pointer.y + y,
        -KEYBOARD_POINTER_LIMIT,
        KEYBOARD_POINTER_LIMIT,
      );
      if (experience.heldLog === null) view.lookToward(pointer);
    }
  }
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKey);

  return {
    setReduced(value: boolean) {
      reduced = value;
    },
    resize() {
      const index = experience.heldLog;
      if (index === null) return;
      carryDepth = Math.max(
        MIN_CARRY_DEPTH,
        -carryPoint.copy(logs[index].group.position).applyMatrix4(camera.matrixWorldInverse).z,
      );
      if (pointerFromMouse) projectMouse();
    },
    resetView() {
      hovered = -1;
      canvas.classList.remove("is-hovering", "is-holding");
    },
    holdKindling() {
      if (experience.mode !== "landscape") return;
      if (experience.heldLog !== null) {
        announce("手に持っている薪を置いてから、火種を持てます。");
        return;
      }
      pointer.set(0.26, -0.36);
      pointerFromMouse = false;
      carryDepth = KINDLING_CARRY_DEPTH;
      // Start near the right hand, independent of the menu pointer.
      const position = carryTarget();
      if (!position) return;
      const index = wood.spawnKindling(position);
      if (index < 0) {
        announce("薪の物理演算がまだ利用できません。");
        return;
      }
      if (!pickUp(index, false, KINDLING_CARRY_DEPTH)) {
        wood.cancel();
        return;
      }
      announce("火種を持ちました。クリックかEnterで置けます。");
      return logs[index];
    },
    cancelCarry() {
      const index = experience.release();
      if (index === null) return false;
      wood.cancel();
      canvas.classList.remove("is-holding");
      return true;
    },
    updateCarry() {
      const index = experience.heldLog;
      if (index !== null) updateCarry(logs[index].group);
    },
    updateHover() {
      if (experience.mode !== "landscape" || experience.heldLog !== null) return;
      const next = findLog();
      if (next !== hovered) {
        hovered = next;
        canvas.classList.toggle("is-hovering", hovered >= 0);
      }
    },
    dispose() {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKey);
    },
  };
}
