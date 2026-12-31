/**
 * Adding a picture with the image dialog (issue 169): from a web address, a
 * path in the vault or a file, as a link to it or stored in the note.
 */

import type { EditorState, TransactionSpec } from "@codemirror/state";
import { formatFileSize } from "./attachment-utils";
import { savedImageLinks } from "./editor-images";
import { fileNameOf } from "./file-path";
import { imageInsertion, imageTypeOf, type ImageFiles } from "./image-insert";
import { linkAddress } from "./link-text";
import { notePathFacet } from "./note-path";

/** A larger picture is not stored in a note. `IMAGE_LIMITS` in `src-tauri/src/commands_web.rs` has the same number. */
export const MAX_EMBEDDED_BYTES = 10 * 1024 * 1024;

/** The place in a note that a picture goes to, and what the dialog starts with. */
export interface ImagePlace {
  notePath: string;
  from: number;
  to: number;
  /** What stands there: the selected words, or nothing. */
  replaced: string;
  cursor: number;
  alt: string;
  address: string;
}

export interface ImageRequest {
  alt: string;
  /** What is in the address field. */
  address: string;
  /** The address is the path of a file that was picked, not something typed. */
  picked: boolean;
  /** Store the picture in the note, not a link to it. */
  embed: boolean;
}

/** What adding a picture needs of the app. `window.electronAPI` has it. */
export interface ImageApp extends ImageFiles {
  readBinaryFile: (filePath: string) => Promise<string | null>;
  readBinaryChunk?: (filePath: string, offset: number, length: number) => Promise<{ base64: string; size: number } | null>;
  webFetchImage: (url: string) => Promise<{ ok: boolean; error: string | null; mime: string; base64: string }>;
}

/** A markdown picture, for finding the one the cursor is in. */
const PICTURE = /!\[[^\]\n]*\]\([^)\n]+\)/g;

export function imagePlace(state: EditorState): ImagePlace {
  const { from: cursor, to: end } = state.selection.main;
  const selected = state.sliceDoc(cursor, end);
  const words = selected.trim();
  const isAddress = /^(?:https?:\/\/|www\.)\S+$/i.test(words);
  let from = cursor + selected.length - selected.trimStart().length;
  if (words === "") {
    from = cursor;
    // One picture cannot stand in the middle of another: it goes behind it.
    const line = state.doc.lineAt(cursor);
    for (const match of line.text.matchAll(PICTURE)) {
      const start = line.from + match.index;
      if (cursor > start && cursor < start + match[0].length) from = start + match[0].length;
    }
  }
  return {
    notePath: state.facet(notePathFacet),
    from,
    to: from + words.length,
    replaced: words,
    cursor,
    alt: isAddress ? "" : words.replace(/\s*[\r\n]+\s*/g, " "),
    address: isAddress ? words : "",
  };
}

/** The alt text as it is written. A bracket would end it, with or without a backslash. */
export function imageAlt(typed: string): string {
  return typed.trim().replace(/\s*[\r\n]+\s*/g, " ").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\\+$/, "");
}

/** A typed address as it is written: a picture's ends at the first `)`. */
export function imageAddress(typed: string): string {
  return linkAddress(typed).replace(/\(/g, "%28").replace(/\)/g, "%29");
}

export type AddressResult = { address: string } | { error: string };

const tooLarge = (bytes: number): AddressResult => ({
  error: `This image is ${formatFileSize(bytes)}. Only images up to ${formatFileSize(MAX_EMBEDDED_BYTES)} can be stored in a note.`,
});

async function embeddedFile(app: ImageApp, path: string, missing: string): Promise<AddressResult> {
  // Asking for nothing of a file still tells its size.
  const size = (await app.readBinaryChunk?.(path, 0, 0))?.size ?? 0;
  if (size > MAX_EMBEDDED_BYTES) return tooLarge(size);
  const base64 = await app.readBinaryFile(path);
  return base64 ? { address: `data:${imageTypeOf(fileNameOf(path))};base64,${base64}` } : { error: missing };
}

/**
 * What goes between `](` and `)` for what was asked in the dialog, or a
 * sentence that says why there is nothing. A picked file is copied into the
 * attachment folder unless it is in the vault, or stored in the note.
 * `fileAt` names the file a path in a note leads to.
 */
export async function addressFor(
  request: Omit<ImageRequest, "alt">,
  app: ImageApp,
  vaultPath: string | undefined,
  notePath: string | undefined,
  fileAt: (address: string) => string | null
): Promise<AddressResult> {
  if (request.picked) {
    if (request.embed) return embeddedFile(app, request.address, "The image could not be read.");
    if (!vaultPath) return { error: "There is no vault open to copy the image into. It can be stored in the note." };
    const [link] = await savedImageLinks(app, vaultPath, notePath, [{ path: request.address }]);
    return link ? { address: link.slice("![](".length, -1) } : { error: "The image could not be copied into the vault." };
  }

  const address = imageAddress(request.address);
  if (!address) return { error: "Enter an address or select a file." };
  if (!request.embed || /^data:/i.test(address)) return { address };
  if (/^https?:\/\//i.test(address)) {
    const image = await app.webFetchImage(address);
    return image.ok ? { address: `data:${image.mime};base64,${image.base64}` } : { error: image.error ?? "The image could not be loaded." };
  }
  const path = fileAt(address);
  const missing = "There is no image at this path in the vault.";
  return path ? embeddedFile(app, path, missing) : { error: missing };
}

/**
 * The change that puts the picture in the note, or null when the note is not
 * what it was when the dialog opened: a save sets its date, a sync brings
 * another version, and the cursor moved along with that.
 */
export function imageChange(
  state: EditorState,
  place: ImagePlace,
  alt: string,
  address: string,
  live: boolean
): TransactionSpec | null {
  const moved = state.selection.main.from - place.cursor;
  const from = place.from + moved;
  const to = place.to + moved;
  if (from < 0 || to > state.doc.length) return null;
  if (state.facet(notePathFacet) !== place.notePath || state.sliceDoc(from, to) !== place.replaced) return null;
  // In a table a bar would start another cell, and a new line would end the table.
  const inTable = /^\s*\|/.test(state.doc.lineAt(from).text);
  const image = `![${inTable ? imageAlt(alt).replace(/\|/g, "\\|") : imageAlt(alt)}](${address})`;
  return imageInsertion(state, [image], { at: from, to, ownLine: live && !inTable });
}
