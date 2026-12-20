/**
 * 3D files of the vault: which files they are, and finding the ones a model
 * refers to (its textures, its material list, its data).
 *
 * Nothing here touches the page, so all of it runs in the tests.
 */

import { childPath, fileNameOf, parentFolderOf } from "./file-path";

/** Roblox models (`.rbxm`, `.rbxmx`) and places (`.rbxl`, `.rbxlx`). */
export const ROBLOX_EXTENSIONS = ["rbxm", "rbxmx", "rbxl", "rbxlx"];
export const MODEL_EXTENSIONS = ["glb", "gltf", "obj", "stl", "ply", "fbx", ...ROBLOX_EXTENSIONS];

export type ModelFormat = "gltf" | "obj" | "stl" | "ply" | "fbx" | "roblox";

/**
 * The largest file that is read. Unpacked and handed to the graphics card, a
 * model takes several times its size.
 */
export const MAX_MODEL_BYTES = 256 * 1024 * 1024;

/** How a file is to be read, or null when it is not a 3D file. */
export function modelFormat(filePath: string): ModelFormat | null {
  const name = fileNameOf(filePath);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (ROBLOX_EXTENSIONS.includes(extension)) return "roblox";
  if (extension === "glb" || extension === "gltf") return "gltf";
  return MODEL_EXTENSIONS.includes(extension) ? (extension as ModelFormat) : null;
}

/**
 * The full path of a file a model names, or null for one that is not beside
 * it: a web address, data written into the model itself, or nothing at all.
 * A model is never a reason to fetch something from the internet.
 *
 * Other programs write the path as it was on the computer the model was made
 * on (`C:\Users\me\wood.png`). Only its name can be of use then, so a full
 * path is looked for beside the model.
 */
export function besideModel(modelPath: string, reference: string): string | null {
  let name = reference.trim();
  if (!name || name.startsWith("//") || /^[a-z][a-z0-9+.-]+:/i.test(name)) return null;
  try {
    name = decodeURIComponent(name);
  } catch {
    // Not written as an address: a "%" that stands for itself.
  }
  name = name.replace(/\\/g, "/");
  if (name.startsWith("/") || /^[a-z]:/i.test(name)) name = name.slice(name.lastIndexOf("/") + 1);

  let folder = parentFolderOf(modelPath);
  const parts = name.split("/").filter((part) => part !== "" && part !== ".");
  while (parts[0] === "..") {
    folder = parentFolderOf(folder);
    parts.shift();
  }
  if (!folder || parts.length === 0 || parts.includes("..")) return null;
  return parts.reduce((path, part) => childPath(path, part), folder);
}

/** "1,204": a count as it is said to a person. */
export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** "12 × 3.5 × 0.25": the size of a model, short enough to read. */
export function sizeOf(size: readonly number[]): string {
  return size.map((side) => Number(side.toPrecision(3)).toLocaleString("en-US", { maximumSignificantDigits: 3 })).join(" × ");
}
