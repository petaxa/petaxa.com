import { Box3 } from "three";
import type { Group } from "three";
import type { FirewoodSize } from "./model";
import { ASH_Y, FIRE } from "../layout";

type FirebedPose = [x: number, z: number, yaw?: number, pitch?: number, roll?: number];
export const FIREBED_LAYOUT: {
  size: FirewoodSize;
  model: FirebedPose;
  placeholder?: FirebedPose;
  layer?: number;
  initiallyLit?: true;
}[] = [
  { size: "large", model: [0, -0.09, 0, 0, Math.PI / 2] },
  // Layered kindling under the fan, with crosswise pieces feeding the rising heat.
  { size: "small", model: [-0.1002, 0.0928, 0.07], initiallyLit: true },
  { size: "small", model: [0.0936, 0.2698, -0.3897] },
  { size: "small", model: [-0.0872, 0.3635, -0.0439] },
  { size: "small", model: [-0.088, 0.204, 0.4396], layer: 4 },
  { size: "small", model: [0.1089, 0.2288, -0.5941], layer: 2, initiallyLit: true },
  { size: "small", model: [0.0068, 0.1774, 0.1413], layer: 3 },
  { size: "small", model: [-0.22, 0.16, 1.48], layer: 1, initiallyLit: true },
  { size: "small", model: [0.02, 0.16, 1.57], layer: 1 },
  { size: "small", model: [0.21, 0.15, 1.67], layer: 1, initiallyLit: true },
  // Each log leans on the crosspiece and overlaps the previous log near its upper end.
  {
    size: "medium",
    model: [-0.3292, 0.1023, 1.1137, 0.6433],
    placeholder: [-0.3042, 0.0753, 1.0527, 0.6496],
  },
  {
    size: "medium",
    model: [-0.0911, 0.0231, 1.3575, 0.8026],
    placeholder: [-0.0732, 0.0225, 1.3849, 0.8092],
  },
  {
    size: "medium",
    model: [0.2439, -0.0021, 2.1466, 0.8326],
    placeholder: [0.175, 0.0209, 1.8786, 0.8422],
  },
];

export function positionFirebedLog(
  log: Group,
  [x, z, yaw = 0, pitch = 0, roll = 0]: FirebedPose,
  layer = 0,
): void {
  log.position.set(FIRE.x + x, 0, FIRE.z + z);
  log.rotation.set(roll, yaw, pitch, "YXZ");
  const bounds = new Box3().setFromObject(log, true);
  log.position.y = ASH_Y - bounds.min.y + layer * (bounds.max.y - bounds.min.y);
}

export type StockSlot = { size: FirewoodSize; offsetX: number };
export const STOCK_LAYOUT: StockSlot[] = [
  { size: "large", offsetX: -2.02 },
  { size: "medium", offsetX: 1.93 },
  { size: "small", offsetX: 2.18 },
  { size: "small", offsetX: 2.41 },
];
