/** What a Roblox model or place file holds, whichever of the two ways it is written. */

export type RbxVector = [x: number, y: number, z: number];

export interface RbxCFrame {
  position: RbxVector;
  /** The rotation matrix, row by row: R00 R01 R02 R10 R11 R12 R20 R21 R22. */
  rotation: number[];
}

/** Red, green and blue, from 0 to 1. */
export type RbxColor = [r: number, g: number, b: number];

/** The properties the viewer reads, under the names the files use. Whatever else a file holds is passed over. */
export interface RbxProperties {
  CFrame?: RbxCFrame;
  size?: RbxVector;
  shape?: number;
  Color3uint8?: RbxColor;
  Transparency?: number;
  Material?: number;
  /** Of a mesh inside a part. */
  MeshType?: number;
  Scale?: RbxVector;
  Offset?: RbxVector;
}

export interface RbxInstance {
  className: string;
  name: string;
  properties: RbxProperties;
  children: RbxInstance[];
}

/** A file that cannot be read. The message is meant for the person who opened it. */
export class RbxError extends Error {}

/** How each property the viewer reads is written. A value of another kind under one of these names is left out. */
export const WANTED: Record<keyof RbxProperties, "cframe" | "vector" | "color" | "float" | "enum"> = {
  CFrame: "cframe",
  size: "vector",
  shape: "enum",
  Color3uint8: "color",
  Transparency: "float",
  Material: "enum",
  MeshType: "enum",
  Scale: "vector",
  Offset: "vector",
};

/**
 * The name a property is read under, or null for one that is passed over.
 * Files have been written with "Size" and "Color" too, by other tools.
 */
export function wantedName(name: string): keyof RbxProperties | null {
  if (Object.hasOwn(WANTED, name)) return name as keyof RbxProperties;
  if (name === "Size") return "size";
  if (name === "Shape") return "shape";
  if (name === "Color") return "Color3uint8";
  return null;
}
