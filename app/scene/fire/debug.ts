import * as THREE from "three";
import type { Combustion } from "./combustion";
import type { PhysicsLog } from "../firewood/physics";

export function createFireDebug(
  scene: THREE.Scene,
  combustion: Combustion,
  logs: readonly PhysicsLog[],
) {
  const positions = new THREE.BufferAttribute(new Float32Array(4096 * 3), 3);
  const colors = new THREE.BufferAttribute(new Float32Array(4096 * 3), 3);
  const vectors = new THREE.BufferAttribute(new Float32Array(64 * 6), 3);
  const nodes = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", positions).setAttribute("color", colors),
    new THREE.PointsMaterial({ size: 0.035, vertexColors: true, depthTest: false }),
  );
  const flow = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", vectors),
    new THREE.LineBasicMaterial({ color: "#71faff", depthTest: false }),
  );
  nodes.frustumCulled = flow.frustumCulled = false;
  nodes.renderOrder = flow.renderOrder = 10;
  scene.add(nodes, flow);
  return {
    update() {
      let count = 0;
      for (const { group } of logs) {
        for (const patch of combustion.patches(group)) {
          if (count >= positions.count) break;
          const p = patch.position;
          const heat = Math.min(1, patch.temperature);
          positions.setXYZ(count, p.x, p.y, p.z);
          colors.setXYZ(count, heat, patch.burning ? 1 : heat * 0.15, 1 - heat);
          count += 1;
        }
      }
      nodes.geometry.setDrawRange(0, count);
      const cells = combustion.cells.slice(0, 64);
      cells.forEach((cell, i) => {
        vectors.setXYZ(i * 2, cell.x, cell.y, cell.z);
        vectors.setXYZ(
          i * 2 + 1,
          cell.x + cell.driftX * 0.24,
          cell.y + cell.rise * 0.24,
          cell.z + cell.driftZ * 0.24,
        );
      });
      flow.geometry.setDrawRange(0, cells.length * 2);
      positions.needsUpdate = colors.needsUpdate = vectors.needsUpdate = true;
    },
    dispose() {
      scene.remove(nodes, flow);
      nodes.geometry.dispose();
      nodes.material.dispose();
      flow.geometry.dispose();
      flow.material.dispose();
    },
  };
}
