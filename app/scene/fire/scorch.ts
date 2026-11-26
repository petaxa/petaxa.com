import { BufferAttribute, Vector3 } from "three";
import type { Group, Material, Mesh } from "three";
import type { ThermalPatch } from "./combustion";

interface ScorchedMesh {
  mesh: Mesh;
  geometry: Mesh["geometry"];
  material: Mesh["material"];
  colors: BufferAttribute;
  patchIndices: Uint8Array;
}

export class WoodScorch {
  private readonly meshes = new Map<Group, ScorchedMesh>();

  update(group: Group, patches: readonly ThermalPatch[]): void {
    const mesh = group.children[0] as Mesh;
    let state = this.meshes.get(group);
    if (state && state.mesh !== mesh) {
      this.restore(state);
      this.meshes.delete(group);
      state = undefined;
    }
    if (!state) {
      if (!patches.some((patch) => patch.char > 0.012)) return;
      const geometry = mesh.geometry;
      const material = mesh.material;
      const positions = geometry.getAttribute("position");
      const patchIndices = new Uint8Array(positions.count);
      mesh.updateMatrix();
      const vertex = new Vector3();
      for (let i = 0; i < positions.count; i++) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrix);
        let nearest = Infinity;
        for (const [j, patch] of patches.entries()) {
          const distance = vertex.distanceToSquared(patch.localPosition);
          if (distance < nearest) {
            nearest = distance;
            patchIndices[i] = j;
          }
        }
      }
      const colorBuffer = new Float32Array(positions.count * 3);
      const colors = new BufferAttribute(colorBuffer, 3);
      mesh.geometry = geometry.clone().setAttribute("color", colors);
      const copy = (source: Material) => {
        const result = source.clone();
        result.vertexColors = true;
        return result;
      };
      mesh.material = Array.isArray(material) ? material.map(copy) : copy(material);
      state = { mesh, geometry, material, colors, patchIndices };
      this.meshes.set(group, state);
    }
    for (let i = 0; i < state.colors.count; i++) {
      const char = Math.sqrt(patches[state.patchIndices[i]].char);
      state.colors.setXYZ(i, 1 - char * 0.88, 1 - char * 0.92, 1 - char * 0.94);
    }
    state.colors.needsUpdate = true;
  }

  private restore({ mesh, geometry, material }: ScorchedMesh): void {
    mesh.geometry.dispose();
    const active = mesh.material;
    for (const item of Array.isArray(active) ? active : [active]) item.dispose();
    mesh.geometry = geometry;
    mesh.material = material;
  }

  dispose(): void {
    for (const state of this.meshes.values()) this.restore(state);
    this.meshes.clear();
  }
}
