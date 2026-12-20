/** A Roblox file's parts as one object to draw. */

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SphereGeometry,
  SRGBColorSpace,
} from "three";
import type { RbxShape, RbxSolid } from "@/lib/roblox/scene";

/** A solid with flat sides, from the corners of each. The corners run counter-clockwise, seen from outside. */
function flatSided(sides: number[][][]): BufferGeometry {
  const corners: number[] = [];
  for (const side of sides) {
    for (let i = 1; i + 1 < side.length; i++) corners.push(...side[0], ...side[i], ...side[i + 1]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(corners), 3));
  geometry.computeVertexNormals();
  return geometry;
}

const H = 0.5;

/** Each shape one unit across, to be stretched to the size of a part. */
const SHAPES: Record<RbxShape, () => BufferGeometry> = {
  block: () => new BoxGeometry(),
  ball: () => new SphereGeometry(H, 32, 20),
  cylinder: () => new CylinderGeometry(H, H, 1, 32).rotateZ(Math.PI / 2),
  pillar: () => new CylinderGeometry(H, H, 1, 32),
  // The upright side is at the back (+z), and the slope comes down to the front.
  wedge: () =>
    flatSided([
      [[-H, -H, -H], [H, -H, -H], [H, -H, H], [-H, -H, H]],
      [[-H, -H, H], [H, -H, H], [H, H, H], [-H, H, H]],
      [[H, -H, -H], [-H, -H, -H], [-H, H, H], [H, H, H]],
      [[H, -H, -H], [H, H, H], [H, -H, H]],
      [[-H, -H, -H], [-H, -H, H], [-H, H, H]],
    ]),
  // The tip is over the right front corner (+x, -z).
  cornerWedge: () =>
    flatSided([
      [[-H, -H, -H], [H, -H, -H], [H, -H, H], [-H, -H, H]],
      [[H, -H, -H], [-H, -H, -H], [H, H, -H]],
      [[H, -H, H], [H, -H, -H], [H, H, -H]],
      [[-H, -H, H], [H, -H, H], [H, H, -H]],
      [[-H, -H, -H], [-H, -H, H], [H, H, -H]],
    ]),
};

/** How much of a box shows that stands in for a mesh the file does not hold. */
const STAND_IN_OPACITY = 0.4;

/**
 * Parts that look alike but for their place, size and color are drawn in one
 * go. A model has thousands of parts and only a handful of these groups.
 */
export function robloxModel(solids: RbxSolid[]): Group {
  const groups = new Map<string, RbxSolid[]>();
  for (const solid of solids) {
    const opacity = Math.round(solid.opacity * (solid.standIn ? STAND_IN_OPACITY : 1) * 50) / 50;
    const key = `${solid.shape}|${solid.glows}|${Math.max(0.02, opacity)}`;
    const group = groups.get(key);
    if (group) group.push(solid);
    else groups.set(key, [solid]);
  }

  const model = new Group();
  const matrix = new Matrix4();
  const color = new Color();
  for (const [key, group] of groups) {
    const [shape, glows, shown] = key.split("|");
    const opacity = Number(shown);
    const look = { transparent: opacity < 1, opacity, depthWrite: opacity === 1 };
    const material = glows === "true" ? new MeshBasicMaterial(look) : new MeshLambertMaterial(look);
    const mesh = new InstancedMesh(SHAPES[shape as RbxShape](), material, group.length);
    group.forEach(({ position: p, rotation: r, size: s, color: c }, i) => {
      // A side of no length would leave its neighbours without a direction to be lit from.
      const [x, y, z] = s.map((side) => Math.max(side, 1e-4));
      matrix.set(
        r[0] * x, r[1] * y, r[2] * z, p[0],
        r[3] * x, r[4] * y, r[5] * z, p[1],
        r[6] * x, r[7] * y, r[8] * z, p[2],
        0, 0, 0, 1
      );
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color.setRGB(c[0], c[1], c[2], SRGBColorSpace));
    });
    model.add(mesh);
  }
  return model;
}
