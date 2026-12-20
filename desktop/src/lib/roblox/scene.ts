/**
 * What there is to draw in a Roblox file: every part as a simple shape with
 * a place, a size and a color.
 *
 * Meshes and unions are not in the file. A file only names them, and Roblox
 * keeps them on its servers, so each is drawn as a box of its size.
 */

import { isBinaryRbx, readBinaryRbx } from "./binary";
import type { RbxColor, RbxInstance, RbxVector } from "./types";
import { readXmlRbx } from "./xml";

/** `cylinder` lies along its x axis, as Roblox's own does; `pillar` stands along y. */
export type RbxShape = "block" | "ball" | "cylinder" | "pillar" | "wedge" | "cornerWedge";

export interface RbxSolid {
  shape: RbxShape;
  position: RbxVector;
  /** Row by row. */
  rotation: number[];
  size: RbxVector;
  color: RbxColor;
  /** From 0, not to be seen, to 1. */
  opacity: number;
  /** Neon: drawn in its full color, whatever the light. */
  glows: boolean;
  /** A box in place of a mesh or union that is not in the file. */
  standIn: boolean;
}

export interface RbxScene {
  solids: RbxSolid[];
  /** Parts that are there but fully transparent. */
  invisible: number;
  standIns: number;
  terrain: boolean;
  /** A place: only what is in its Workspace is drawn, as in the game. */
  place: boolean;
  roots: RbxInstance[];
}

/** Classes that are a box, whatever their `shape` would say. */
const BOXES = new Set(["TrussPart", "SpawnLocation", "Seat", "VehicleSeat", "SkateboardPlatform", "FlagStand", "Platform"]);
/** Classes whose shape is kept on Roblox's servers. */
const ELSEWHERE = new Set(["MeshPart", "UnionOperation", "IntersectOperation", "PartOperation"]);

const PART_SHAPES: RbxShape[] = ["ball", "block", "cylinder", "wedge", "cornerWedge"];
/** By number: head, torso, wedge, sphere, cylinder, file, brick. A head is close to a standing cylinder. */
const MESH_SHAPES: (RbxShape | null)[] = ["pillar", "block", "wedge", "ball", "cylinder", null, "block"];

const NEON = 288;
const DEFAULT_SIZE: RbxVector = [4, 1.2, 2];
const DEFAULT_COLOR: RbxColor = [163 / 255, 162 / 255, 165 / 255];
const UNTURNED = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Whether a class is drawn at all. */
function isPart(className: string): boolean {
  return (
    className === "Part" || className === "WedgePart" || className === "CornerWedgePart" ||
    BOXES.has(className) || ELSEWHERE.has(className)
  );
}

/** A part as a shape, or null when its numbers cannot be drawn. */
function solidOf(part: RbxInstance): RbxSolid | null {
  const { CFrame, size = DEFAULT_SIZE, shape: number = 1, Color3uint8: color = DEFAULT_COLOR, Transparency = 0, Material } = part.properties;
  let [x, y, z] = size;
  let [px, py, pz] = CFrame?.position ?? [0, 0, 0];
  const r = CFrame?.rotation ?? UNTURNED;

  let shape: RbxShape = "block";
  let standIn = ELSEWHERE.has(part.className);
  if (part.className === "WedgePart") shape = "wedge";
  else if (part.className === "CornerWedgePart") shape = "cornerWedge";
  else if (part.className === "Part") shape = PART_SHAPES[number] ?? "block";

  // A ball and a cylinder stay round: the shorter side counts.
  if (shape === "ball") x = y = z = Math.min(x, y, z);
  else if (shape === "cylinder") y = z = Math.min(y, z);

  // A mesh inside a part takes the place of the part's own shape.
  const mesh = part.children.find((child) => ["SpecialMesh", "BlockMesh", "CylinderMesh"].includes(child.className));
  if (mesh && !standIn) {
    const meshShape = mesh.className === "BlockMesh" ? "block" : mesh.className === "CylinderMesh" ? "pillar" : MESH_SHAPES[mesh.properties.MeshType ?? 0];
    if (meshShape) {
      shape = meshShape;
      const scale = mesh.properties.Scale ?? [1, 1, 1];
      [x, y, z] = [size[0] * scale[0], size[1] * scale[1], size[2] * scale[2]];
      const [ox, oy, oz] = mesh.properties.Offset ?? [0, 0, 0];
      px += r[0] * ox + r[1] * oy + r[2] * oz;
      py += r[3] * ox + r[4] * oy + r[5] * oz;
      pz += r[6] * ox + r[7] * oy + r[8] * oz;
    } else {
      shape = "block";
      [x, y, z] = size;
      standIn = true;
    }
  }

  if (![px, py, pz, x, y, z, ...r].every(Number.isFinite)) return null;
  return {
    shape,
    position: [px, py, pz],
    rotation: r,
    size: [Math.abs(x), Math.abs(y), Math.abs(z)],
    color: color.map((c) => Math.min(1, Math.max(0, c || 0))) as RbxColor,
    opacity: 1 - Math.min(1, Math.max(0, Transparency || 0)),
    glows: Material === NEON,
    standIn,
  };
}

/** What is drawn of a file's instances. */
export function rbxScene(roots: RbxInstance[]): RbxScene {
  const workspace = roots.find((root) => root.className === "Workspace");
  const scene: RbxScene = { solids: [], invisible: 0, standIns: 0, terrain: false, place: !!workspace, roots };

  // A list in place of a function that calls itself: models can be nested without end.
  const waiting = workspace ? [workspace] : [...roots];
  while (waiting.length > 0) {
    const instance = waiting.pop() as RbxInstance;
    for (const child of instance.children) waiting.push(child);
    if (instance.className === "Terrain") scene.terrain = true;
    if (!isPart(instance.className)) continue;
    const solid = solidOf(instance);
    if (!solid) continue;
    if (solid.opacity < 0.01) {
      scene.invisible++;
      continue;
    }
    if (solid.standIn) scene.standIns++;
    scene.solids.push(solid);
  }
  return scene;
}

export interface RbxFocus {
  min: RbxVector;
  max: RbxVector;
}

/** With fewer parts than this, the whole of it is what there is to look at. */
const FEW_PARTS = 12;

/**
 * Where most of the parts are, or null when that is simply everywhere.
 *
 * A build often stands on a ground plate many times its size, or has a few
 * parts far away. With all of it in view the build itself would be a dot, so
 * the plates and the outermost few parts do not count here.
 */
export function rbxFocus(solids: RbxSolid[]): RbxFocus | null {
  if (solids.length < FEW_PARTS) return null;
  const longest = (solid: RbxSolid) => Math.max(...solid.size);
  const axes = [0, 1, 2] as const;
  const ends = (list: RbxSolid[], axis: number, cut: number): [number, number] => {
    const places = list.map((solid) => solid.position[axis]).sort((a, b) => a - b);
    const skip = Math.floor(places.length * cut);
    return [places[skip], places[places.length - 1 - skip]];
  };

  const spread = Math.max(...axes.map((axis) => ends(solids, axis, 0)).map(([low, high]) => high - low));
  const whole = solids.reduce((most, solid) => Math.max(most, longest(solid)), spread);
  const build = solids.filter((solid) => longest(solid) <= whole / 4);
  if (build.length < solids.length / 2) return null;

  // Places are the middles of parts: room for half a common part on every side.
  const sides = build.map(longest).sort((a, b) => a - b);
  const room = sides[Math.floor(sides.length / 2)] / 2;
  const range = axes.map((axis) => ends(build, axis, 0.03));
  const min = range.map(([low]) => low - room) as RbxVector;
  const max = range.map(([, high]) => high + room) as RbxVector;
  // Not much smaller than the whole: then nothing is gained by cutting its edges off.
  if (Math.hypot(...axes.map((axis) => max[axis] - min[axis])) > whole * 0.6) return null;
  return { min, max };
}

/** Read a Roblox file. Which of the two ways it is written is told from its contents, not from its name. */
export function readRbx(bytes: Uint8Array): RbxInstance[] {
  return isBinaryRbx(bytes) ? readBinaryRbx(bytes) : readXmlRbx(new TextDecoder().decode(bytes));
}
