import { AdditiveBlending, DoubleSide } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { Node } from "three/webgpu";
import { positionLocal, sRGBTransferEOTF, uniform, uv, vec2, vec3, vec4 } from "three/tsl";

function hash(point: Node<"vec2">) {
  return point.dot(vec2(127.1, 311.7)).sin().mul(43758.5453).fract();
}

function noise(point: Node<"vec2">) {
  const cell = point.floor();
  const offset = point.fract();
  const fade = offset.mul(offset).mul(offset.mul(-2).add(3));
  const bottom = fade.x.mix(hash(cell), hash(cell.add(vec2(1, 0))));
  const top = fade.x.mix(hash(cell.add(vec2(0, 1))), hash(cell.add(vec2(1, 1))));
  return fade.y.mix(bottom, top);
}

export function createFlameMaterial() {
  const time = uniform(0);
  const strength = uniform(0);
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
    fog: false,
  });

  const coords = uv();
  const height = coords.y;
  const sway = height.mul(7).sub(time.mul(1.8)).sin().mul(height.pow(2)).mul(0.09);
  material.positionNode = positionLocal.add(vec3(sway, 0, 0));

  const turbulence = noise(vec2(coords.x.mul(5), height.mul(6).sub(time.mul(1.7))));
  const center = height.mul(5).sub(time).sin().mul(0.06).mul(height).add(0.5);
  const width = height.oneMinus().mul(0.31).add(turbulence.mul(0.08));
  const shape = coords.x.sub(center).abs().smoothstep(width.mul(0.45), width).oneMinus();
  const tip = height.smoothstep(turbulence.mul(0.25).add(0.65), 1).oneMinus();
  const alpha = shape.mul(tip).mul(height.smoothstep(0, 0.1)).mul(strength).mul(0.82);
  const color = shape.mul(height.oneMinus()).mix(vec3(1, 0.21, 0.025), vec3(1, 0.78, 0.32));
  material.fragmentNode = vec4(sRGBTransferEOTF(color) as Node<"vec3">, alpha);
  return { material, time, strength };
}
