/**
 * Sound and video files of the vault: which files they are, and reading one
 * for a player.
 *
 * Nothing here touches the page, so all of it runs in the tests.
 */

/**
 * The files a player is shown for. `AUDIO_EXTENSION` and `VIDEO_EXTENSION` in
 * `embed-utils.ts` name the same ones (a test holds the two together), and so
 * does `DROPPED_EXTENSIONS` in `src-tauri/src/scope.rs`.
 *
 * `.webm` is listed as video. The app's own recordings are sound in a
 * `.webm` file, and a video player plays those too.
 */
export const VIDEO_EXTENSIONS = ["mp4", "webm", "mov", "mkv", "ogv"];
export const AUDIO_EXTENSIONS = ["mp3", "wav", "m4a", "ogg", "flac", "3gp"];

export type PlayerKind = "audio" | "video";

const MEDIA_TYPES: Record<string, string> = {
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac", "3gp": "audio/3gpp",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", ogv: "video/ogg",
};

/** The extension of a file name or path in lower case, without the dot. "" when there is none. */
function extensionOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** The player a file gets, or null when it is neither sound nor video. */
export function playerKind(fileName: string): PlayerKind | null {
  const extension = extensionOf(fileName);
  if (VIDEO_EXTENSIONS.includes(extension)) return "video";
  if (AUDIO_EXTENSIONS.includes(extension)) return "audio";
  return null;
}

/**
 * True for the type of a sound or video file a player is shown for. While a
 * file is dragged over the page its type is all that is told of it.
 */
export function isPlayableType(type: string): boolean {
  const known = type.toLowerCase();
  return Object.values(MEDIA_TYPES).includes(known) || ["audio/x-wav", "audio/x-m4a", "audio/x-flac", "audio/mp3"].includes(known);
}

/** The type a player is told for a file: "video/mp4". */
export function mediaType(fileName: string): string {
  return MEDIA_TYPES[extensionOf(fileName)] || "application/octet-stream";
}

/** "312 MB", "1.4 GB", "1 GB": a file's size as it is said to a person. */
export function sizeInWords(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1).replace(/\.0$/, "")} GB`;
}

/** The types asked about to find out whether the system plays anything at all. */
const COMMON_VIDEO_TYPES = ["video/mp4", "video/webm", "video/ogg"];
const COMMON_AUDIO_TYPES = ["audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav"];

/**
 * False where sound and video cannot be played at all. `canPlay` is asked
 * the way a player is: "" means no.
 *
 * The AppImage up to 3.1.0 came without the system's media plugins. There
 * every answer is "", and a player that was started all the same stopped
 * the whole window. One "maybe" is enough to go on: a type the system
 * cannot say anything about (a `.mkv`, a `.mov`) is left for the player to
 * try, and to say so itself when it fails.
 */
export function playsAnything(canPlay: (kind: PlayerKind, type: string) => string): boolean {
  return (
    COMMON_VIDEO_TYPES.some((type) => canPlay("video", type) !== "") ||
    COMMON_AUDIO_TYPES.some((type) => canPlay("audio", type) !== "")
  );
}

/**
 * A file up to this size is read as soon as its tab is shown. A larger one
 * waits for a press on its start button: a tab can be one of those opened
 * again when the app starts, and nobody asked for 400 MB to be read then.
 */
export const READ_AT_ONCE_BYTES = 64 * 1024 * 1024;

/** How much of a file is asked for in one call. The app hands over 16 MB at most. */
export const MEDIA_CHUNK_BYTES = 8 * 1024 * 1024;

/**
 * The largest file a player takes. A player holds all of the file it plays
 * in memory, so a film of several gigabytes is refused with a word about it
 * instead of being read until the app runs out.
 *
 * Measured on Linux (WebKitGTK 2.54) with a file of 289 MB: the app holds
 * about 2.3 times the file while it plays, and for a few seconds, as the
 * player takes the file in, five to six times. It is given back when the
 * player goes. At this limit that would come to about 1.2 GB and 3 GB;
 * those two are worked out from the one file, not measured.
 */
export const MAX_PLAYABLE_BYTES = 512 * 1024 * 1024;

/** The calls that reading a file needs. `window.electronAPI` has them. */
export interface MediaReader {
  readBinaryChunk?: (filePath: string, offset: number, length: number) => Promise<{ base64: string; size: number } | null>;
  readBinaryFile: (filePath: string) => Promise<string | null>;
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** What came of reading a file: the file, or its size when it is over the limit. */
export type MediaRead = { blob: Blob; size: number } | { tooLarge: number };

export interface MediaReadOptions {
  /** Told after every piece: how many bytes are here, and how many there are. */
  onProgress?: (read: number, size: number) => void;
  /** Asked between pieces. Reading stops, with null, once it says true. */
  stopped?: () => boolean;
  /** Files above this many bytes are not read. Default: no limit. */
  limit?: number;
}

/**
 * Read a file of the vault, piece by piece.
 *
 * Read whole, a large file is held several times over on its way here: 300 MB
 * took 2.8 GB and stopped the window for ten seconds. In pieces it takes its
 * own size and the window stays awake between them.
 *
 * Null when the file could not be read, when it changed size while it was
 * read, or when `stopped` said so.
 */
export async function readFileBlob(
  reader: MediaReader,
  filePath: string,
  options: MediaReadOptions = {}
): Promise<MediaRead | null> {
  const type = mediaType(filePath);
  const { onProgress, stopped, limit } = options;

  if (!reader.readBinaryChunk) {
    const base64 = await reader.readBinaryFile(filePath);
    if (!base64 || stopped?.()) return null;
    const bytes = base64ToBytes(base64);
    if (limit !== undefined && bytes.length > limit) return { tooLarge: bytes.length };
    onProgress?.(bytes.length, bytes.length);
    return { blob: new Blob([bytes], { type }), size: bytes.length };
  }

  const first = await reader.readBinaryChunk(filePath, 0, MEDIA_CHUNK_BYTES);
  if (!first || stopped?.()) return null;
  const size = first.size;
  if (limit !== undefined && size > limit) return { tooLarge: size };

  // Each piece is put into the file as it comes, and let go of. Kept in a
  // list until the end, the pieces would be held twice at that moment.
  let blob = new Blob([], { type });
  let read = 0;
  let piece: { base64: string; size: number } | null = first;
  for (;;) {
    if (piece.size !== size) return null;
    const bytes = base64ToBytes(piece.base64);
    if (bytes.length === 0) break;
    blob = new Blob([blob, bytes], { type });
    read += bytes.length;
    onProgress?.(Math.min(read, size), size);
    if (read >= size) break;
    piece = await reader.readBinaryChunk(filePath, read, MEDIA_CHUNK_BYTES);
    if (!piece || stopped?.()) return null;
  }
  if (read !== size) return null;
  return { blob, size };
}
