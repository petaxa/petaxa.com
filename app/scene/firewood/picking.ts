import * as THREE from "three";

const KINDLING_PICK_PADDING = 0.065;
const LOG_PICK_PADDING = 0.012;

export function createFirewoodPicker(logs: readonly { group: THREE.Group }[]) {
  const pickBounds = new THREE.Box3();
  const pickCenter = new THREE.Vector3();
  const pickIntersections: THREE.Intersection[] = [];

  return function pickLog(raycaster: THREE.Raycaster): number {
    let nearest = Infinity;
    let direct = -1;
    let nearestPadding = Infinity;
    let padded = -1;
    for (let i = 0; i < logs.length; i++) {
      const log = logs[i].group;
      pickBounds.setFromObject(log);
      if (raycaster.ray.intersectsBox(pickBounds)) {
        pickIntersections.length = 0;
        raycaster.intersectObject(log, true, pickIntersections);
        const hit = pickIntersections[0];
        if (hit && hit.distance < nearest) {
          nearest = hit.distance;
          direct = i;
        }
      }
      // Only use the enlarged target if the cursor misses every visible log surface.
      pickBounds.expandByScalar(
        log.userData.firewoodSize === "small" ? KINDLING_PICK_PADDING : LOG_PICK_PADDING,
      );
      if (!raycaster.ray.intersectsBox(pickBounds)) continue;
      const distance = raycaster.ray.distanceSqToPoint(pickBounds.getCenter(pickCenter));
      if (distance < nearestPadding) {
        nearestPadding = distance;
        padded = i;
      }
    }
    return direct >= 0 ? direct : padded;
  };
}
