/**
 * Reading a 3D file into something to draw.
 *
 * Every file comes through the app, the textures of a model included, and
 * only from the vault. Nothing is fetched from the internet: an address in
 * a model is left alone.
 */

import {
  Box3,
  Camera,
  DoubleSide,
  Light,
  Loader,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  Texture,
  TextureLoader,
  Vector3,
  type BufferGeometry,
  type InstancedMesh,
  type Material,
  type Object3D,
} from "three";
import { fileNameOf } from "@/lib/file-path";
import { readFileBlob, sizeInWords } from "@/lib/media-files";
import { MAX_MODEL_BYTES, besideModel, countOf, modelFormat, sizeOf } from "@/lib/model-files";
import { readRbx, rbxFocus, rbxScene } from "@/lib/roblox/scene";
import { RbxError, type RbxInstance } from "@/lib/roblox/types";
import { robloxModel } from "./roblox-model";

export interface LoadedModel {
  object: Object3D;
  /** False when the file holds nothing that can be drawn. */
  drawable: boolean;
  /** What the file is, in a few words: "288 parts", "12 × 3 × 4 studs". */
  facts: string[];
  /** What is not shown as it is, and why. */
  notes: string[];
  /** Which way the front of the model looks along z: Roblox's towards -z, the others' towards +z. */
  front: 1 | -1;
  /** Its materials reflect the room they are in, and a metal one is black without a room. */
  reflects: boolean;
  /** The part of it to look at first, when that is not the whole. */
  focus: Box3 | null;
  /** Everything in a Roblox file, for the list beside the model. */
  contents: RbxInstance[] | null;
}

/** A file that cannot be shown. The message is for the person who opened it. */
export class ModelError extends Error {}

interface Asked {
  onProgress: (percent: number) => void;
  stopped: () => boolean;
}

/** A model's own files, read from the vault. */
class Beside {
  private readonly urls: string[] = [];
  readonly missing = new Set<string>();

  constructor(private readonly modelPath: string) {}

  private async read(reference: string, from: string): Promise<Blob | null> {
    const path = besideModel(from, reference);
    if (!path) return null;
    const result = await readFileBlob(window.electronAPI, path, { limit: MAX_MODEL_BYTES }).catch(() => null);
    return result && "blob" in result ? result.blob : null;
  }

  /** An address of the page's own for a file beside the model, or null when there is none. */
  async url(reference: string, from = this.modelPath): Promise<string | null> {
    const blob = await this.read(reference, from);
    if (!blob) {
      this.missing.add(reference);
      return null;
    }
    const url = URL.createObjectURL(blob);
    this.urls.push(url);
    return url;
  }

  async text(reference: string): Promise<string | null> {
    return (await this.read(reference, this.modelPath))?.text() ?? null;
  }

  done() {
    for (const url of this.urls) URL.revokeObjectURL(url);
  }
}

/** A white dot, for a texture that is not there: the model keeps its plain color instead of turning black. */
function white(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 1, 1);
  }
  return canvas;
}

/** Takes the place of the loaders' own way of getting a texture, which is to ask the network for it. */
class BesideTextures extends TextureLoader {
  readonly coming: Promise<void>[] = [];

  constructor(private readonly beside: Beside, private readonly from: string) {
    super();
  }

  load(reference: string, onLoad?: (texture: Texture<HTMLImageElement>) => void): Texture<HTMLImageElement> {
    const own = /^(blob|data):/i.test(reference);
    const texture = new Texture<HTMLImageElement>();
    const arrive = async () => {
      const url = own ? reference : await this.beside.url(reference, this.from);
      let image: HTMLImageElement | HTMLCanvasElement = white();
      if (url) {
        const picture = new Image();
        picture.src = url;
        try {
          await picture.decode();
          image = picture;
        } catch {
          this.beside.missing.add(own ? "a picture in the file" : reference);
        }
      }
      texture.image = image as HTMLImageElement;
      texture.needsUpdate = true;
      onLoad?.(texture);
    };
    this.coming.push(arrive());
    return texture;
  }
}

/** A manager that lets the loaders reach what is in the page already, and nothing else. */
function closedManager(): LoadingManager {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => (/^(blob|data):/i.test(url) ? url : "data:,"));
  return manager;
}

async function loadGltf(filePath: string, bytes: ArrayBuffer, beside: Beside): Promise<Object3D> {
  const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import("three/addons/loaders/GLTFLoader.js"),
    import("three/addons/libs/meshopt_decoder.module.js"),
  ]);
  const loader = new GLTFLoader(closedManager());
  loader.setMeshoptDecoder(MeshoptDecoder);

  let data: ArrayBuffer | string = bytes;
  if (!new TextDecoder().decode(bytes.slice(0, 4)).startsWith("glTF")) {
    // The text form names its data and pictures: each gets an address the loader can reach.
    const gltf = JSON.parse(new TextDecoder().decode(bytes)) as Record<"buffers" | "images", { uri?: string }[] | undefined>;
    const place = async (entry: { uri?: string }, needed: boolean) => {
      if (!entry.uri || /^data:/i.test(entry.uri)) return;
      const url = await beside.url(entry.uri);
      if (!url && needed) {
        throw new ModelError(`${fileNameOf(filePath)} needs the file ${entry.uri}, which is not beside it.`);
      }
      entry.uri = url ?? "data:,";
    };
    await Promise.all([
      ...(gltf.buffers ?? []).map((entry) => place(entry, true)),
      ...(gltf.images ?? []).map((entry) => place(entry, false)),
    ]);
    data = JSON.stringify(gltf);
  }
  return (await loader.parseAsync(data, "")).scene;
}

async function loadObj(filePath: string, bytes: ArrayBuffer, beside: Beside): Promise<Object3D> {
  const [{ OBJLoader }, { MTLLoader }] = await Promise.all([
    import("three/addons/loaders/OBJLoader.js"),
    import("three/addons/loaders/MTLLoader.js"),
  ]);
  const text = new TextDecoder().decode(bytes);
  const loader = new OBJLoader(closedManager());
  const lists = [...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].map((match) => match[1]);
  const coming: Promise<void>[] = [];
  if (lists.length > 0) {
    const read = await Promise.all(lists.map((name) => beside.text(name)));
    lists.forEach((name, i) => read[i] === null && beside.missing.add(name));
    // A picture is named from where the list of materials is, which can be a folder of its own.
    const textures = new BesideTextures(beside, besideModel(filePath, lists[0]) ?? filePath);
    const manager = closedManager();
    manager.addHandler(/^/, textures as Loader);
    const materials = new MTLLoader(manager).parse(read.filter((list) => list !== null).join("\n"), "");
    materials.preload();
    loader.setMaterials(materials);
    coming.push(...textures.coming);
  }
  const object = loader.parse(text);
  await Promise.all(coming);
  return object;
}

async function loadFbx(filePath: string, bytes: ArrayBuffer, beside: Beside): Promise<Object3D> {
  const { FBXLoader } = await import("three/addons/loaders/FBXLoader.js");
  const textures = new BesideTextures(beside, filePath);
  const manager = closedManager();
  manager.addHandler(/^/, textures as Loader);
  const object = new FBXLoader(manager).parse(bytes, "");
  await Promise.all(textures.coming);
  return object;
}

/** A bare shape, as 3D printing and scanning have it, in a plain grey or the colors it brings. */
function plainMesh(geometry: BufferGeometry): Mesh {
  if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
  const vertexColors = geometry.hasAttribute("color");
  return new Mesh(geometry, new MeshStandardMaterial({ color: vertexColors ? 0xffffff : 0xb4b8c0, roughness: 0.75, vertexColors }));
}

async function loadStl(bytes: ArrayBuffer): Promise<Object3D> {
  const { STLLoader } = await import("three/addons/loaders/STLLoader.js");
  const mesh = plainMesh(new STLLoader().parse(bytes));
  // For a printer, up is z.
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

async function loadPly(bytes: ArrayBuffer): Promise<Object3D> {
  const { PLYLoader } = await import("three/addons/loaders/PLYLoader.js");
  const geometry = new PLYLoader().parse(bytes);
  if (geometry.index) return plainMesh(geometry);
  // A scan can be dots and no surface.
  const vertexColors = geometry.hasAttribute("color");
  return new Points(geometry, new PointsMaterial({ size: 2, sizeAttenuation: false, color: vertexColors ? 0xffffff : 0xb4b8c0, vertexColors }));
}

function triangles(object: Object3D): number {
  let count = 0;
  object.traverse((child) => {
    const mesh = child as InstancedMesh;
    if (!mesh.isMesh) return;
    const corners = mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position")?.count ?? 0;
    count += (corners / 3) * (mesh.isInstancedMesh ? mesh.count : 1);
  });
  return Math.round(count);
}

/** The lights and cameras of a file are for its own scene. Here the viewer has its own. */
function withoutLights(object: Object3D): Object3D {
  const extra: Object3D[] = [];
  object.traverse((child) => {
    if (child instanceof Light || child instanceof Camera) extra.push(child);
  });
  for (const child of extra) child.removeFromParent();
  return object;
}

function bothSides(object: Object3D) {
  object.traverse((child) => {
    const material = (child as Mesh).material as Material | Material[] | undefined;
    for (const one of material ? [material].flat() : []) one.side = DoubleSide;
  });
}

/** The size of what there is to draw, or null when there is nothing. */
function extent(object: Object3D): Vector3 | null {
  const box = new Box3().setFromObject(object);
  const size = box.getSize(new Vector3());
  const whole = [...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite);
  return whole && !box.isEmpty() && size.length() > 0 ? size : null;
}

function loadRoblox(bytes: ArrayBuffer): LoadedModel {
  const scene = rbxScene(readRbx(new Uint8Array(bytes)));
  const object = robloxModel(scene.solids);
  const size = extent(object);
  const facts = [countOf(scene.solids.length, "part")];
  if (size) facts.push(`${sizeOf(size.toArray())} studs`);

  const notes: string[] = [];
  if (!size) {
    notes.push(
      scene.place
        ? "There are no parts in this place's Workspace. A game can also build them when it starts."
        : "There are no parts to draw in this file."
    );
  }
  if (scene.standIns > 0) {
    notes.push(
      `${countOf(scene.standIns, "mesh is", "meshes are")} shown as a see-through box: the file only names ${scene.standIns === 1 ? "it" : "them"}, and the shape is on Roblox's servers.`
    );
  }
  if (scene.invisible > 0) notes.push(`${countOf(scene.invisible, "part is", "parts are")} fully transparent and not shown.`);
  if (scene.terrain) notes.push("Terrain is not shown.");
  const focus = rbxFocus(scene.solids);
  return {
    object,
    drawable: size !== null,
    facts,
    notes,
    front: -1,
    reflects: false,
    focus: focus && new Box3(new Vector3(...focus.min), new Vector3(...focus.max)),
    contents: scene.roots,
  };
}

/** What to say about a file a loader gave up on. */
function reason(name: string, error: unknown): string {
  if (error instanceof ModelError || error instanceof RbxError) return error.message;
  const text = error instanceof Error ? error.message : String(error);
  if (/draco/i.test(text)) return `${name} is packed with Draco, which Noteriv cannot open. Export it without compression to see it here.`;
  if (/ktx2|basis/i.test(text)) return `${name} has KTX2 textures, which Noteriv cannot open. Export it with PNG or JPEG textures to see it here.`;
  return `${name} could not be read as a 3D file. It may be damaged, or of a version Noteriv does not know.`;
}

/** Read a 3D file of the vault. Null when it is no longer wanted. Throws a `ModelError` that says what is wrong. */
export async function loadModel(filePath: string, { onProgress, stopped }: Asked): Promise<LoadedModel | null> {
  const name = fileNameOf(filePath);
  const file = await readFileBlob(window.electronAPI, filePath, {
    limit: MAX_MODEL_BYTES,
    stopped,
    onProgress: (read, size) => size > 0 && onProgress(Math.floor((read / size) * 100)),
  }).catch(() => null);
  if (stopped()) return null;
  if (!file) throw new ModelError(`${name} could not be read.`);
  if ("tooLarge" in file) {
    throw new ModelError(`${name} is too large to show here (${sizeInWords(file.tooLarge)}). A file of up to ${sizeInWords(MAX_MODEL_BYTES)} opens in the app.`);
  }
  const bytes = await file.blob.arrayBuffer();

  const beside = new Beside(filePath);
  try {
    const format = modelFormat(filePath);
    if (format === "roblox") return loadRoblox(bytes);
    const object = withoutLights(
      await (format === "gltf"
        ? loadGltf(filePath, bytes, beside)
        : format === "obj"
          ? loadObj(filePath, bytes, beside)
          : format === "fbx"
            ? loadFbx(filePath, bytes, beside)
            : format === "stl"
              ? loadStl(bytes)
              : loadPly(bytes))
    );
    // These come with no word on which side of a surface is the outer one, or with a wrong one.
    if (format !== "gltf" && format !== "fbx") bothSides(object);

    const size = extent(object);
    if (!size) throw new ModelError(`There is nothing to draw in ${name}.`);
    const count = triangles(object);
    const missing = [...beside.missing];
    return {
      object,
      drawable: true,
      facts: [...(count > 0 ? [countOf(count, "triangle")] : []), sizeOf(size.toArray())],
      notes: missing.length > 0 ? [`Not found beside the model: ${missing.slice(0, 3).map(fileNameOf).join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.`] : [],
      front: 1,
      reflects: format === "gltf" || format === "stl" || format === "ply",
      focus: null,
      contents: null,
    };
  } catch (error) {
    console.warn("3D file:", error);
    throw new ModelError(reason(name, error));
  } finally {
    beside.done();
  }
}
