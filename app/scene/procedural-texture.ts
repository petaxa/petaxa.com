import * as THREE from "three";

export function seededRandom(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

export function makeTexture(kind: "soil" | "bark" | "end"): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available");
  const random = seededRandom(42);
  ctx.fillStyle = kind === "soil" ? "#6c6555" : kind === "bark" ? "#61503b" : "#aa8558";
  ctx.fillRect(0, 0, 256, 256);
  if (kind === "end") {
    for (let r = 5; r < 130; r += 5 + random() * 4) {
      ctx.strokeStyle = `rgba(65,38,20,${0.1 + random() * 0.25})`;
      ctx.lineWidth = 1 + random();
      ctx.beginPath();
      ctx.ellipse(128, 128, r, r * 0.96, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    for (let i = 0; i < 9000; i++) {
      const x = random() * 256;
      const y = random() * 256;
      ctx.fillStyle = random() > 0.5 ? "#1d1b1555" : "#cbc0a133";
      ctx.fillRect(
        x,
        y,
        kind === "soil" ? 1 + random() * 3 : 1,
        kind === "soil" ? 1 + random() * 2 : 4 + random() * 30,
      );
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  if (kind === "soil") texture.repeat.set(32, 32);
  texture.anisotropy = 2;
  return texture;
}
