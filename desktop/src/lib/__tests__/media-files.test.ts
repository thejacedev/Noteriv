import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseEmbed } from "../embed-utils";
import { DROP_EXTENSIONS } from "../image-insert";
import {
  AUDIO_EXTENSIONS,
  MEDIA_CHUNK_BYTES,
  VIDEO_EXTENSIONS,
  isPlayableType,
  mediaType,
  playerKind,
  playsAnything,
  readFileBlob,
  sizeInWords,
  type MediaReader,
} from "../media-files";

describe("which files get a player", () => {
  it("tells video from sound by the extension, whatever its case", () => {
    expect(playerKind("clip.mp4")).toBe("video");
    expect(playerKind("Trips/Sea View.MOV")).toBe("video");
    expect(playerKind("C:\\Users\\me\\talk.webm")).toBe("video");
    expect(playerKind("song.mp3")).toBe("audio");
    expect(playerKind("memo.M4A")).toBe("audio");
  });

  it("has no player for anything else", () => {
    expect(playerKind("photo.png")).toBeNull();
    expect(playerKind("note.md")).toBeNull();
    expect(playerKind("mp4")).toBeNull();
    expect(playerKind(".mp4")).toBeNull();
    expect(playerKind("folder.mp4/readme")).toBeNull();
  });

  it("names the same files as an embed does", () => {
    for (const extension of VIDEO_EXTENSIONS) expect(parseEmbed(`clip.${extension}`).kind).toBe("video");
    for (const extension of AUDIO_EXTENSIONS) expect(parseEmbed(`clip.${extension}`).kind).toBe("audio");
  });

  it("lets the app copy in exactly the files the editor takes when they are dropped", () => {
    const rust = readFileSync(path.resolve(__dirname, "../../../src-tauri/src/scope.rs"), "utf8");
    const list = rust.match(/const DROPPED_EXTENSIONS: \[&str; \d+\] = \[([^\]]*)\]/);
    expect(list).not.toBeNull();
    const names = Array.from(list![1].matchAll(/"([^"]+)"/g), (match) => match[1]);
    expect(names).toEqual(DROP_EXTENSIONS);
  });

  it("knows a type for every one of them", () => {
    for (const extension of [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS]) {
      expect(mediaType(`x.${extension}`)).toMatch(/^(video|audio)\//);
      expect(isPlayableType(mediaType(`x.${extension}`))).toBe(true);
    }
    expect(mediaType("x.bin")).toBe("application/octet-stream");
    expect(isPlayableType("VIDEO/MP4")).toBe(true);
    expect(isPlayableType("image/png")).toBe(false);
    expect(isPlayableType("")).toBe(false);
  });

  it("says a size the way a person would", () => {
    expect(sizeInWords(300)).toBe("1 KB");
    expect(sizeInWords(512 * 1024)).toBe("512 KB");
    expect(sizeInWords(303 * 1024 * 1024)).toBe("303 MB");
    expect(sizeInWords(1.5 * 1024 * 1024 * 1024)).toBe("1.5 GB");
    expect(sizeInWords(1024 * 1024 * 1024)).toBe("1 GB");
  });
});

describe("whether the system plays anything at all", () => {
  it("says no only when every common type is refused", () => {
    // The AppImage up to 3.1.0, read in the app itself: every answer is empty.
    expect(playsAnything(() => "")).toBe(false);
  });

  it("goes on when one type gets a maybe", () => {
    expect(playsAnything(() => "maybe")).toBe(true);
    expect(playsAnything((kind, type) => (type === "audio/wav" ? "maybe" : ""))).toBe(true);
    expect(playsAnything((kind, type) => (kind === "video" && type === "video/webm" ? "probably" : ""))).toBe(true);
  });

  it("asks the player of the right kind", () => {
    const asked: string[] = [];
    playsAnything((kind, type) => {
      asked.push(`${kind} ${type}`);
      return "";
    });
    expect(asked.every((line) => line.split(" ")[1].startsWith(line.split(" ")[0] + "/"))).toBe(true);
    expect(asked.length).toBeGreaterThan(4);
  });
});

/** A file of `size` bytes, each byte its place in the file, and the calls made for it. */
function fakeReader(size: number, options: { whole?: boolean; maxPerCall?: number } = {}) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) bytes[i] = i % 251;
  const calls: string[] = [];
  const reader: MediaReader = {
    readBinaryFile: async () => {
      calls.push("whole");
      return Buffer.from(bytes).toString("base64");
    },
  };
  if (!options.whole) {
    reader.readBinaryChunk = async (_path, offset, length) => {
      calls.push(`${offset}+${length}`);
      const take = Math.min(length, options.maxPerCall ?? length);
      return { base64: Buffer.from(bytes.subarray(offset, offset + take)).toString("base64"), size };
    };
  }
  return { reader, bytes, calls };
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

describe("readFileBlob", () => {
  it("reads a small file in one call", async () => {
    const { reader, bytes, calls } = fakeReader(1000);
    const read = await readFileBlob(reader, "/vault/clip.mp4");
    expect(read && "blob" in read).toBe(true);
    if (!read || !("blob" in read)) return;
    expect(read.size).toBe(1000);
    expect(read.blob.type).toBe("video/mp4");
    expect(await bytesOf(read.blob)).toEqual(bytes);
    expect(calls).toEqual([`0+${MEDIA_CHUNK_BYTES}`]);
  });

  it("puts the pieces of a larger file together in order, and says how far it is", async () => {
    // The app may hand over less than was asked for; the next piece starts where the last one ended.
    const { reader, bytes, calls } = fakeReader(2500, { maxPerCall: 1000 });
    const progress: string[] = [];
    const read = await readFileBlob(reader, "/vault/song.mp3", {
      onProgress: (here, size) => progress.push(`${here}/${size}`),
    });
    if (!read || !("blob" in read)) throw new Error("not read");
    expect(await bytesOf(read.blob)).toEqual(bytes);
    expect(read.blob.type).toBe("audio/mpeg");
    expect(calls).toEqual([`0+${MEDIA_CHUNK_BYTES}`, `1000+${MEDIA_CHUNK_BYTES}`, `2000+${MEDIA_CHUNK_BYTES}`]);
    expect(progress).toEqual(["1000/2500", "2000/2500", "2500/2500"]);
  });

  it("does not read a file that is over the limit, and tells its size", async () => {
    const { reader, calls } = fakeReader(5000, { maxPerCall: 1000 });
    expect(await readFileBlob(reader, "/vault/film.mp4", { limit: 4999 })).toEqual({ tooLarge: 5000 });
    expect(calls).toHaveLength(1);
    const exact = await readFileBlob(reader, "/vault/film.mp4", { limit: 5000 });
    expect(exact && "blob" in exact).toBe(true);
  });

  it("gives up when the file cannot be read, or a later piece cannot", async () => {
    const gone: MediaReader = { readBinaryChunk: async () => null, readBinaryFile: async () => null };
    expect(await readFileBlob(gone, "/vault/clip.mp4")).toBeNull();

    const { reader } = fakeReader(3000, { maxPerCall: 1000 });
    const real = reader.readBinaryChunk!;
    reader.readBinaryChunk = async (file, offset, length) => (offset >= 1000 ? null : real(file, offset, length));
    expect(await readFileBlob(reader, "/vault/clip.mp4")).toBeNull();
  });

  it("gives up when the file changes size while it is read", async () => {
    const { reader } = fakeReader(3000, { maxPerCall: 1000 });
    const real = reader.readBinaryChunk!;
    reader.readBinaryChunk = async (file, offset, length) => {
      const piece = await real(file, offset, length);
      return piece && offset >= 1000 ? { ...piece, size: 2000 } : piece;
    };
    expect(await readFileBlob(reader, "/vault/clip.mp4")).toBeNull();
  });

  it("gives up when the file ends before its size is reached", async () => {
    const { reader } = fakeReader(3000, { maxPerCall: 1000 });
    const real = reader.readBinaryChunk!;
    reader.readBinaryChunk = async (file, offset, length) =>
      offset >= 2000 ? { base64: "", size: 3000 } : real(file, offset, length);
    expect(await readFileBlob(reader, "/vault/clip.mp4")).toBeNull();
  });

  it("stops between pieces when it is told to", async () => {
    const { reader, calls } = fakeReader(5000, { maxPerCall: 1000 });
    let stop = false;
    const read = await readFileBlob(reader, "/vault/clip.mp4", {
      onProgress: (here) => { if (here >= 2000) stop = true; },
      stopped: () => stop,
    });
    expect(read).toBeNull();
    expect(calls).toHaveLength(3);
  });

  it("reads an empty file as an empty file", async () => {
    const { reader } = fakeReader(0);
    const read = await readFileBlob(reader, "/vault/empty.mp4");
    if (!read || !("blob" in read)) throw new Error("not read");
    expect(read.size).toBe(0);
  });

  it("reads the file whole where the app cannot hand it over in pieces", async () => {
    const { reader, bytes, calls } = fakeReader(1500, { whole: true });
    const progress: string[] = [];
    const read = await readFileBlob(reader, "/vault/clip.webm", {
      onProgress: (here, size) => progress.push(`${here}/${size}`),
    });
    if (!read || !("blob" in read)) throw new Error("not read");
    expect(await bytesOf(read.blob)).toEqual(bytes);
    expect(read.blob.type).toBe("video/webm");
    expect(calls).toEqual(["whole"]);
    expect(progress).toEqual(["1500/1500"]);
    expect(await readFileBlob(reader, "/vault/clip.webm", { limit: 100 })).toEqual({ tooLarge: 1500 });
  });
});
