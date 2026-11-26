import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { output: { type: "string" } } });
const source = fileURLToPath(
  new URL("../artwork/firewood/set/firewood-set.blend", import.meta.url),
);
const output = values.output
  ? resolve(values.output)
  : fileURLToPath(new URL("../app/assets/firewood/firewood-set.glb", import.meta.url));
if (!output.toLowerCase().endsWith(".glb")) throw new Error("--output must end in .glb");

const macBlender = "/Applications/Blender.app/Contents/MacOS/Blender";
const blender = process.env.BLENDER_BIN ?? (existsSync(macBlender) ? macBlender : "blender");
const sizes = ["large", "medium", "small"];

// Blender exposes its glTF export operator through its bundled Python API.
// Only this export command runs inside Blender. The .blend file is never saved.
const exportScene = `
import bpy
import sys

sizes = ${JSON.stringify(sizes)}
objects = list(bpy.context.view_layer.objects)
logs = [obj for obj in objects if obj.type == "MESH" and obj.get("firewood_size") in sizes]
if sorted(obj["firewood_size"] for obj in logs) != sizes:
    raise RuntimeError("Expected one visible firewood mesh of each size")
for obj in objects:
    obj.select_set(obj in logs)
for obj in logs:
    obj.location = (0, 0, 0)
bpy.context.view_layer.update()
result = bpy.ops.export_scene.gltf(
    filepath=sys.argv[sys.argv.index("--") + 1],
    export_format="GLB",
    use_selection=True,
    use_active_scene=True,
    export_extras=True,
    export_animations=False,
    export_yup=True,
)
if "FINISHED" not in result:
    raise RuntimeError("GLB export did not finish")
`;

function verifyGlb(path: string): void {
  const bytes = readFileSync(path);
  if (
    bytes.length < 20 ||
    bytes.toString("ascii", 0, 4) !== "glTF" ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length ||
    bytes.toString("ascii", 16, 20) !== "JSON"
  ) {
    throw new Error("Blender did not produce a valid glTF 2.0 binary");
  }
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  if (
    jsonEnd + 8 > bytes.length ||
    bytes.toString("ascii", jsonEnd + 4, jsonEnd + 8) !== "BIN\0" ||
    jsonEnd + 8 + bytes.readUInt32LE(jsonEnd) !== bytes.length
  ) {
    throw new Error("GLB geometry or texture data is incomplete");
  }
  const manifest = JSON.parse(bytes.toString("utf8", 20, jsonEnd)) as {
    nodes?: { mesh?: number; extras?: { firewood_size?: string } }[];
    meshes?: unknown[];
  };
  const meshes = manifest.nodes?.filter((node) => typeof node.mesh === "number") ?? [];
  const exportedSizes = new Set(meshes.map((node) => node.extras?.firewood_size));
  if (
    manifest.meshes?.length !== sizes.length ||
    meshes.length !== sizes.length ||
    !sizes.every((size) => exportedSizes.has(size))
  ) {
    throw new Error("GLB must contain exactly one large, medium, and small firewood mesh");
  }
}

const staging = mkdtempSync(join(dirname(output), ".firewood-export-"));
try {
  const glb = join(staging, "firewood-set.glb");
  const result = spawnSync(
    blender,
    [
      "--background",
      "--factory-startup",
      "--disable-autoexec",
      "--python-exit-code",
      "1",
      source,
      "--python-expr",
      exportScene,
      "--",
      glb,
    ],
    { stdio: "inherit" },
  );
  if (result.error && "code" in result.error && result.error.code === "ENOENT") {
    throw new Error("Blender was not found. Install Blender or set BLENDER_BIN.");
  }
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Blender export failed (${result.signal ?? result.status})`);
  }
  verifyGlb(glb);
  renameSync(glb, output);
  console.log(`Exported ${output}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
