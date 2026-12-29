/**
 * Putting a picture into a note: one pasted from the clipboard, or one
 * dragged onto the editor from outside the app. The picture is saved in the
 * attachment folder and a link to it is written at the cursor or at the drop.
 * A video or a sound file goes in the same way, and shows as a player.
 *
 * Nothing here touches the page, so all of it runs in the tests.
 */

import { nameKey } from "./name-key";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import { fileNameOf } from "./file-path";
import { encodePath } from "./link-resolve";
import { vaultRelative } from "./vault-links";
import { AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, isPlayableType } from "./media-files";

/** The kinds of picture the editor shows. */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"];

/**
 * The kinds of file that go into a note when they are dropped on it or
 * pasted: pictures, then video, then sound. `DROPPED_EXTENSIONS` in
 * `src-tauri/src/scope.rs` is the same list: a dropped file may only be
 * copied into the vault when it is one of these.
 */
export const DROP_EXTENSIONS = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS];

const EXTENSION_FOR_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/bmp": "bmp",
};

/** The media type of a picture with this name. */
export function imageTypeOf(name: string): string {
  const extension = extensionOf(name).replace("jpeg", "jpg");
  return Object.keys(EXTENSION_FOR_TYPE).find((type) => EXTENSION_FOR_TYPE[type] === extension) ?? "image/png";
}

/** The extension of a file name in lower case, without the dot. "" when there is none. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImageName(name: string): boolean {
  return IMAGE_EXTENSIONS.includes(extensionOf(name));
}

/** True for a file that goes into a note when it is dropped or pasted. */
export function isDroppableName(name: string): boolean {
  return DROP_EXTENSIONS.includes(extensionOf(name));
}

/**
 * The extension to save a clipboard file under, or null when it is not a
 * picture the editor shows. The type decides when there is one: a bitmap
 * copied in another program arrives under a made-up name.
 */
export function imageExtensionFor(file: { name: string; type: string }): string | null {
  const byType = EXTENSION_FOR_TYPE[file.type.toLowerCase()];
  if (byType) return byType;
  const byName = extensionOf(file.name);
  return IMAGE_EXTENSIONS.includes(byName) ? byName : null;
}

/**
 * The extension to save a dropped or pasted file under, or null when it is
 * not a file the editor shows in a note. A picture goes by its type first; a
 * video or a sound file comes under its own name.
 */
export function droppedExtensionFor(file: { name: string; type: string }): string | null {
  const picture = imageExtensionFor(file);
  if (picture) return picture;
  const byName = extensionOf(file.name);
  return DROP_EXTENSIONS.includes(byName) ? byName : null;
}

/**
 * True for the type of a picture the editor shows. While a file is dragged
 * over the page its type is all that is told of it; the name comes with the
 * drop.
 */
export function isImageType(type: string): boolean {
  return Object.keys(EXTENSION_FOR_TYPE).includes(type.toLowerCase());
}

/** The same for every file that goes into a note: a picture, a video or sound. */
export function isDroppableType(type: string): boolean {
  return isImageType(type) || isPlayableType(type);
}

/** The name for a picture that had none: `pasted-image-20261117-185230.png`. */
export function pastedImageName(now: Date, extension: string): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return `pasted-image-${day}-${time}.${extension}`;
}

/**
 * A file name that can stand in a markdown link as it is, and be a file on
 * any system. Spaces become dashes; brackets, which would end the link
 * early, and the characters a link or Windows reads as something else are
 * left out. Letters of every script are kept.
 */
export function safeImageName(name: string): string {
  const extension = extensionOf(name);
  const base = extension ? name.slice(0, name.length - extension.length - 1) : name;
  const safe = (text: string) =>
    text
      .replace(/\s+/g, "-")
      .replace(/[\u0000-\u001f\u007f()<>[\]{}%#?*"|\\/:]/g, "")
      .replace(/-{2,}/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "");
  const cleanBase = safe(base) || "image";
  const cleanExtension = safe(name.slice(name.length - extension.length));
  return extension && cleanExtension ? `${cleanBase}.${cleanExtension}` : cleanBase;
}

/**
 * `name`, or `name-1`, `name-2`... when a file of that name is there
 * already. `taken` holds each name's `nameKey`: on Windows and macOS
 * `Photo.png` and `photo.png` are one file.
 */
export function freeName(taken: ReadonlySet<string>, name: string): string {
  if (!taken.has(nameKey(name))) return name;
  const extension = extensionOf(name);
  const base = extension ? name.slice(0, name.length - extension.length - 1) : name;
  const tail = extension ? name.slice(name.length - extension.length - 1) : "";
  for (let n = 1; ; n++) {
    const candidate = `${base}-${n}${tail}`;
    if (!taken.has(nameKey(candidate))) return candidate;
  }
}

/** Base64 of some bytes, built in pieces: a large picture cannot be spread into one call. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/**
 * Where a drag is, in the page's own coordinates. The app reports it in the
 * units of the window system: device pixels on Windows, and the same units
 * as the page on Linux and macOS.
 */
export function dropPoint(
  at: { x: number; y: number },
  platform: string,
  pixelRatio: number
): { x: number; y: number } {
  const scale = platform === "win32" && pixelRatio > 0 ? pixelRatio : 1;
  return { x: at.x / scale, y: at.y / scale };
}

/**
 * True when a paste brought nothing the page can use: no file with anything
 * in it, no text and no list of addresses. It is the moment to ask the app
 * what is on the clipboard. On Linux this is what arrives with WebKitGTK 2.50
 * when the clipboard holds a picture, and with WebKitGTK 2.54 when the
 * picture is not a PNG: the page is then handed a file of no bytes.
 * The types are not looked at: with 2.50 they are empty even for text.
 */
export function pasteIsEmpty(data: {
  files: ArrayLike<{ size: number }> | null;
  getData: (type: string) => string;
}): boolean {
  const files = Array.from(data.files ?? []);
  return files.every((file) => file.size === 0) && data.getData("text/plain") === "" && data.getData("text/uri-list") === "";
}

/**
 * A picture to put into a note: a file somewhere on the disk, bytes from the
 * clipboard, or a picture the app read from the clipboard and handed over as
 * base64. A video or a sound file the page was handed comes as the file
 * itself, to be saved piece by piece.
 */
export type ImageSource =
  | { path: string }
  | { name: string; bytes: Uint8Array }
  | { name: string; base64: string }
  | { name: string; file: Blob };

/** The file calls that saving a picture needs. `window.electronAPI` has them. */
export interface ImageFiles {
  createDir: (dirPath: string) => Promise<boolean>;
  readDir: (dirPath: string) => Promise<{ name: string }[]>;
  copyFile: (src: string, dest: string) => Promise<boolean>;
  writeBinaryFile: (filePath: string, base64: string) => Promise<boolean>;
  appendBinaryFile?: (filePath: string, base64: string) => Promise<boolean>;
  deleteFile?: (filePath: string) => Promise<boolean>;
}

/** How much of a file goes to the app in one message. */
export const WRITE_PIECE_BYTES = 4 * 1024 * 1024;

/**
 * Save what is in `file` as `target`, in pieces: a video in one message
 * would be held several times over, as base64, on its way to the disk. When
 * a piece cannot be written the part that was is removed, so that no half
 * of a video is left in the vault.
 */
export async function writeInPieces(files: ImageFiles, target: string, file: Blob): Promise<boolean> {
  const piece = async (from: number) =>
    bytesToBase64(new Uint8Array(await file.slice(from, from + WRITE_PIECE_BYTES).arrayBuffer()));
  if (!files.appendBinaryFile || file.size <= WRITE_PIECE_BYTES) {
    return files.writeBinaryFile(target, bytesToBase64(new Uint8Array(await file.arrayBuffer())));
  }
  for (let from = 0; from < file.size; from += WRITE_PIECE_BYTES) {
    let written = false;
    try {
      const base64 = await piece(from);
      written = from === 0 ? await files.writeBinaryFile(target, base64) : await files.appendBinaryFile(target, base64);
    } catch {
      written = false;
    }
    if (!written) {
      if (from > 0) await files.deleteFile?.(target).catch(() => false);
      return false;
    }
  }
  return true;
}

/**
 * Save pictures into the attachment folder and return a markdown image for
 * each one that was saved, in the order given. A video or a sound file is
 * written the same way: the editor shows a player for it.
 *
 * A file that is already in the vault is linked where it is. Any other is
 * copied, under its own name made safe for a link; a name that is taken
 * gets a number, so that no picture is written over another.
 */
/**
 * The files that are being written at this moment, by path in lower case.
 * A second paste can come while the first is still being saved (the paste
 * keys held down are enough), before its file shows up in the folder. Left
 * alone both would take the same name, and the pieces of two videos would
 * land in one file.
 */
const beingWritten = new Set<string>();

export async function saveImages(
  files: ImageFiles,
  vaultPath: string,
  folder: string,
  images: ImageSource[]
): Promise<string[]> {
  const links: string[] = [];
  const directory = `${vaultPath}/${folder}`;
  let taken: Set<string> | null = null;

  for (const image of images) {
    if ("path" in image) {
      const inside = vaultRelative(vaultPath, image.path);
      if (inside) {
        links.push(`![](${encodePath(inside)})`);
        continue;
      }
    }

    if (!taken) {
      await files.createDir(directory);
      const entries = await files.readDir(directory).catch(() => []);
      taken = new Set(entries.map((entry) => nameKey(entry.name)));
    }

    const wanted = safeImageName("path" in image ? fileNameOf(image.path) : image.name);
    let name = freeName(taken, wanted);
    while (beingWritten.has(nameKey(`${directory}/${name}`))) {
      taken.add(nameKey(name));
      name = freeName(taken, wanted);
    }
    const target = `${directory}/${name}`;
    const claim = nameKey(target);
    beingWritten.add(claim);
    let saved = false;
    try {
      if ("path" in image) saved = await files.copyFile(image.path, target);
      else if ("file" in image) saved = await writeInPieces(files, target, image.file);
      else saved = await files.writeBinaryFile(target, "base64" in image ? image.base64 : bytesToBase64(image.bytes));
    } catch {
      saved = false;
    } finally {
      beingWritten.delete(claim);
    }
    if (!saved) continue;
    taken.add(nameKey(name));
    links.push(`![](${folder}/${name})`);
  }

  return links;
}

/**
 * The change that writes image links into a note.
 *
 * They go in at `at`, over the text up to `to` when that is given, or over
 * the selection when no place is given. With
 * `ownLine`, links that end their line are followed by a new line with the
 * cursor on it: the editor shows the line under the cursor as markdown, so
 * this is what makes the picture appear at once.
 */
export function imageInsertion(
  state: EditorState,
  links: string[],
  options: { at?: number; to?: number; ownLine: boolean }
): TransactionSpec | null {
  if (links.length === 0) return null;
  const length = state.doc.length;
  const selection = state.selection.main;
  const from = options.at === undefined ? selection.from : Math.max(0, Math.min(options.at, length));
  const to = options.at === undefined ? selection.to : Math.max(from, Math.min(options.to ?? from, length));

  const line = state.doc.lineAt(to);
  const endsLine = state.doc.sliceString(to, line.to).trim() === "";
  const insert = links.join("\n") + (options.ownLine && endsLine ? "\n" : "");

  return {
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
    userEvent: "input.paste",
  };
}
