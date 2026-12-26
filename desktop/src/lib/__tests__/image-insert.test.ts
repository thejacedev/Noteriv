import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import {
  WRITE_PIECE_BYTES,
  bytesToBase64,
  dropPoint,
  droppedExtensionFor,
  extensionOf,
  freeName,
  imageExtensionFor,
  imageInsertion,
  isDroppableName,
  isDroppableType,
  isImageName,
  isImageType,
  pasteIsEmpty,
  pastedImageName,
  safeImageName,
  saveImages,
  writeInPieces,
  type ImageFiles,
} from "../image-insert";

describe("names", () => {
  it("reads the extension in lower case", () => {
    expect(extensionOf("Photo.PNG")).toBe("png");
    expect(extensionOf("archive.tar.gz")).toBe("gz");
    expect(extensionOf("README")).toBe("");
    expect(extensionOf(".gitignore")).toBe("");
  });

  it("knows a picture by its name", () => {
    expect(isImageName("a.jpeg")).toBe(true);
    expect(isImageName("a.SVG")).toBe(true);
    expect(isImageName("a.pdf")).toBe(false);
    expect(isImageName("png")).toBe(false);
  });

  it("knows a picture by its type, which is all a drag tells before the drop", () => {
    expect(isImageType("image/png")).toBe(true);
    expect(isImageType("IMAGE/SVG+XML")).toBe(true);
    expect(isImageType("image/bmp")).toBe(true);
    expect(isImageType("image/tiff")).toBe(false);
    expect(isImageType("text/plain")).toBe(false);
    expect(isImageType("")).toBe(false);
    expect(isImageType("constructor")).toBe(false);
  });

  it("takes the extension of a clipboard file from its type first", () => {
    expect(imageExtensionFor({ name: "image.png", type: "image/png" })).toBe("png");
    expect(imageExtensionFor({ name: "whatever", type: "image/jpeg" })).toBe("jpg");
    expect(imageExtensionFor({ name: "drawing.svg", type: "IMAGE/SVG+XML" })).toBe("svg");
    expect(imageExtensionFor({ name: "photo.webp", type: "" })).toBe("webp");
    expect(imageExtensionFor({ name: "notes.txt", type: "text/plain" })).toBeNull();
    expect(imageExtensionFor({ name: "scan.tiff", type: "image/tiff" })).toBeNull();
  });

  it("names a pasted picture after the time", () => {
    expect(pastedImageName(new Date(2026, 10, 7, 9, 5, 3), "png")).toBe("pasted-image-20261107-090503.png");
  });

  it("makes a name that can stand in a link", () => {
    expect(safeImageName("photo.png")).toBe("photo.png");
    expect(safeImageName("my cat (1).png")).toBe("my-cat-1.png");
    expect(safeImageName("Screenshot 2026-11-17 at 18.52.30.PNG")).toBe("Screenshot-2026-11-17-at-18.52.30.PNG");
    expect(safeImageName("a%20b#c?.jpg")).toBe("a20bc.jpg");
    expect(safeImageName("<tag>[x]{y}.gif")).toBe("tagxy.gif");
  });

  it("keeps letters of other scripts", () => {
    expect(safeImageName("截图 2026.png")).toBe("截图-2026.png");
    expect(safeImageName("фото кота.jpg")).toBe("фото-кота.jpg");
  });

  it("gives a name to a file that is left with none", () => {
    expect(safeImageName("???.png")).toBe("image.png");
    expect(safeImageName(".hidden.png")).toBe("hidden.png");
    expect(safeImageName("  .png")).toBe("image.png");
    expect(safeImageName("")).toBe("image");
  });

  it("numbers a name that is taken, whatever its case", () => {
    expect(freeName(new Set(), "cat.png")).toBe("cat.png");
    expect(freeName(new Set(["cat.png"]), "cat.png")).toBe("cat-1.png");
    expect(freeName(new Set(["cat.png", "cat-1.png"]), "Cat.PNG")).toBe("Cat-2.PNG");
    expect(freeName(new Set(["noext"]), "noext")).toBe("noext-1");
  });
});

describe("pasteIsEmpty", () => {
  const paste = (files: number, data: Record<string, string>, size = 10) => ({
    files: Array.from({ length: files }, () => ({ size })),
    getData: (type: string) => data[type] ?? "",
  });

  it("is true for a paste with no file, no text and no addresses", () => {
    expect(pasteIsEmpty(paste(0, {}))).toBe(true);
    expect(pasteIsEmpty({ files: null, getData: () => "" })).toBe(true);
  });

  it("is true when the only file has nothing in it", () => {
    // WebKitGTK 2.54 with a bitmap that is not a PNG on the clipboard.
    expect(pasteIsEmpty(paste(1, {}, 0))).toBe(true);
    expect(pasteIsEmpty(paste(1, { "text/plain": "hello" }, 0))).toBe(false);
  });

  it("does not count a web page's markup: a picture copied in a browser comes with some", () => {
    expect(pasteIsEmpty(paste(0, { "text/html": '<img src="https://example.com/a.png">' }))).toBe(true);
  });

  it("is false when there is text, even only spaces", () => {
    expect(pasteIsEmpty(paste(0, { "text/plain": "hello" }))).toBe(false);
    expect(pasteIsEmpty(paste(0, { "text/plain": " " }))).toBe(false);
  });

  it("is false when there is a file or a list of addresses", () => {
    expect(pasteIsEmpty(paste(1, {}))).toBe(false);
    expect(pasteIsEmpty(paste(0, { "text/uri-list": "file:///home/me/cat.png" }))).toBe(false);
  });
});

describe("bytesToBase64", () => {
  it("matches the platform's base64 for a picture larger than one piece", () => {
    const bytes = new Uint8Array(100_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) % 256;
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  });

  it("handles nothing", () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe("");
  });
});

describe("dropPoint", () => {
  it("divides by the pixel ratio on Windows only", () => {
    expect(dropPoint({ x: 300, y: 150 }, "win32", 1.5)).toEqual({ x: 200, y: 100 });
    expect(dropPoint({ x: 300, y: 150 }, "linux", 2)).toEqual({ x: 300, y: 150 });
    expect(dropPoint({ x: 300, y: 150 }, "darwin", 2)).toEqual({ x: 300, y: 150 });
    // Before the platform is known, and with a ratio that makes no sense.
    expect(dropPoint({ x: 300, y: 150 }, "", 2)).toEqual({ x: 300, y: 150 });
    expect(dropPoint({ x: 300, y: 150 }, "win32", 0)).toEqual({ x: 300, y: 150 });
  });
});

describe("video and sound that are dropped or pasted", () => {
  it("takes them by their name", () => {
    expect(isDroppableName("Holiday film.MP4")).toBe(true);
    expect(isDroppableName("screen.webm")).toBe(true);
    expect(isDroppableName("tune.mp3")).toBe(true);
    expect(isDroppableName("photo.png")).toBe(true);
    expect(isDroppableName("notes.txt")).toBe(false);
    expect(isDroppableName("archive.zip")).toBe(false);
  });

  it("keeps the extension of the file, and goes by the type for a picture only", () => {
    expect(droppedExtensionFor({ name: "clip.MOV", type: "video/quicktime" })).toBe("mov");
    expect(droppedExtensionFor({ name: "clip.mkv", type: "" })).toBe("mkv");
    expect(droppedExtensionFor({ name: "image.png", type: "image/png" })).toBe("png");
    // A type alone is not enough for a video: it is saved under its own name.
    expect(droppedExtensionFor({ name: "clip", type: "video/mp4" })).toBeNull();
    expect(droppedExtensionFor({ name: "notes.txt", type: "text/plain" })).toBeNull();
  });

  it("knows them by type while they are dragged over the page", () => {
    expect(isDroppableType("video/mp4")).toBe(true);
    expect(isDroppableType("video/x-matroska")).toBe(true);
    expect(isDroppableType("audio/mpeg")).toBe(true);
    expect(isDroppableType("image/png")).toBe(true);
    expect(isDroppableType("text/plain")).toBe(false);
    expect(isDroppableType("application/pdf")).toBe(false);
  });
});

/** The file calls, with the folder's contents kept in a list and every call written down. */
function fakeFiles(existing: string[] = [], refuse: (path: string) => boolean = () => false) {
  const names = [...existing];
  const calls: string[] = [];
  const written = new Map<string, string>();
  const files: ImageFiles = {
    createDir: async (dir) => { calls.push(`createDir ${dir}`); return true; },
    readDir: async (dir) => { calls.push(`readDir ${dir}`); return names.map((name) => ({ name })); },
    copyFile: async (src, dest) => {
      calls.push(`copy ${src} -> ${dest}`);
      if (refuse(src)) return false;
      names.push(dest.split("/").pop()!);
      return true;
    },
    writeBinaryFile: async (path, base64) => {
      calls.push(`write ${path}`);
      if (refuse(path)) return false;
      written.set(path, base64);
      names.push(path.split("/").pop()!);
      return true;
    },
  };
  return { files, calls, written };
}

describe("saveImages", () => {
  it("copies a file from outside the vault under its own name", async () => {
    const { files, calls } = fakeFiles();
    const links = await saveImages(files, "/vault", "attachments", [{ path: "/home/me/Pictures/cat.png" }]);
    expect(links).toEqual(["![](attachments/cat.png)"]);
    expect(calls).toEqual([
      "createDir /vault/attachments",
      "readDir /vault/attachments",
      "copy /home/me/Pictures/cat.png -> /vault/attachments/cat.png",
    ]);
  });

  it("does not write over a picture that is there, whatever its case", async () => {
    const { files, calls } = fakeFiles(["Cat.PNG"]);
    const links = await saveImages(files, "/vault", "attachments", [{ path: "/tmp/cat.png" }]);
    expect(links).toEqual(["![](attachments/cat-1.png)"]);
    expect(calls.at(-1)).toBe("copy /tmp/cat.png -> /vault/attachments/cat-1.png");
  });

  it("does not write over a picture whose accent is written the other way", async () => {
    const { files, calls } = fakeFiles(["Cafe\u0301.png"]);
    await saveImages(files, "/vault", "attachments", [{ path: "/tmp/caf\u00e9.png" }]);
    expect(calls.at(-1)).toBe("copy /tmp/caf\u00e9.png -> /vault/attachments/caf\u00e9-1.png");
  });

  it("keeps two pictures of one name apart in a single drop", async () => {
    const { files } = fakeFiles();
    const links = await saveImages(files, "/vault", "attachments", [{ path: "/a/shot.png" }, { path: "/b/shot.png" }]);
    expect(links).toEqual(["![](attachments/shot.png)", "![](attachments/shot-1.png)"]);
  });

  it("makes the saved name safe for a link", async () => {
    const { files } = fakeFiles();
    const links = await saveImages(files, "/vault", "files", [{ path: "C:\\Users\\me\\my cat (1).png" }]);
    expect(links).toEqual(["![](files/my-cat-1.png)"]);
  });

  it("links a file that is already in the vault where it is", async () => {
    const { files, calls } = fakeFiles();
    const links = await saveImages(files, "/vault", "attachments", [{ path: "/vault/Trips/sea view.png" }]);
    expect(links).toEqual(["![](Trips/sea%20view.png)"]);
    expect(calls).toEqual([]);
  });

  it("writes clipboard bytes as base64", async () => {
    const { files, written } = fakeFiles();
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const links = await saveImages(files, "/vault", "attachments", [
      { name: "pasted-image-20261117-185230.png", bytes },
    ]);
    expect(links).toEqual(["![](attachments/pasted-image-20261117-185230.png)"]);
    expect(written.get("/vault/attachments/pasted-image-20261117-185230.png")).toBe(
      Buffer.from(bytes).toString("base64")
    );
  });

  it("writes a picture the app handed over as base64 without touching it", async () => {
    const { files, written } = fakeFiles(["pasted-image-20261118-101500.png"]);
    const links = await saveImages(files, "/vault", "attachments", [
      { name: "pasted-image-20261118-101500.png", base64: "iVBORw0KGgo=" },
    ]);
    expect(links).toEqual(["![](attachments/pasted-image-20261118-101500-1.png)"]);
    expect(written.get("/vault/attachments/pasted-image-20261118-101500-1.png")).toBe("iVBORw0KGgo=");
  });

  it("leaves out a picture that could not be saved and keeps its name free", async () => {
    const { files } = fakeFiles([], (path) => path === "/x/broken.png");
    const links = await saveImages(files, "/vault", "attachments", [
      { path: "/x/broken.png" },
      { path: "/y/broken.png" },
      { path: "/y/fine.png" },
    ]);
    expect(links).toEqual(["![](attachments/broken.png)", "![](attachments/fine.png)"]);
  });

  it("carries on when the folder cannot be listed or a call throws", async () => {
    const { files } = fakeFiles();
    files.readDir = async () => { throw new Error("no"); };
    files.copyFile = async (src) => { if (src === "/a/1.png") throw new Error("gone"); return true; };
    const links = await saveImages(files, "/vault", "attachments", [{ path: "/a/1.png" }, { path: "/a/2.png" }]);
    expect(links).toEqual(["![](attachments/2.png)"]);
  });
});

/** File calls that keep what was written as bytes, with pieces added to the end. */
function pieceFiles(failAt: number | null = null) {
  const disk = new Map<string, Buffer>();
  const calls: string[] = [];
  let pieces = 0;
  const { files } = fakeFiles();
  const take = (path: string, base64: string, append: boolean) => {
    const bytes = Buffer.from(base64, "base64");
    calls.push(`${append ? "append" : "write"} ${bytes.length}`);
    if (pieces++ === failAt) return false;
    if (append && !disk.has(path)) return false;
    disk.set(path, append ? Buffer.concat([disk.get(path)!, bytes]) : bytes);
    return true;
  };
  files.writeBinaryFile = async (path, base64) => take(path, base64, false);
  files.appendBinaryFile = async (path, base64) => take(path, base64, true);
  files.deleteFile = async (path) => {
    calls.push(`delete ${path}`);
    return disk.delete(path);
  };
  return { files, disk, calls };
}

function videoOf(size: number): { blob: Blob; bytes: Buffer } {
  const bytes = Buffer.alloc(size);
  for (let i = 0; i < size; i += 4096) bytes[i] = (i / 4096) % 251;
  bytes[size - 1] = 7;
  return { blob: new Blob([new Uint8Array(bytes)], { type: "video/mp4" }), bytes };
}

describe("writeInPieces", () => {
  it("writes a small file in one call", async () => {
    const { files, disk, calls } = pieceFiles();
    const { blob, bytes } = videoOf(5000);
    expect(await writeInPieces(files, "/vault/a/clip.mp4", blob)).toBe(true);
    expect(calls).toEqual(["write 5000"]);
    expect(disk.get("/vault/a/clip.mp4")!.equals(bytes)).toBe(true);
  });

  it("writes a large file piece by piece, and the file is the same", async () => {
    const { files, disk, calls } = pieceFiles();
    const size = WRITE_PIECE_BYTES * 2 + 1234;
    const { blob, bytes } = videoOf(size);
    expect(await writeInPieces(files, "/vault/a/film.mp4", blob)).toBe(true);
    expect(calls).toEqual([`write ${WRITE_PIECE_BYTES}`, `append ${WRITE_PIECE_BYTES}`, "append 1234"]);
    expect(disk.get("/vault/a/film.mp4")!.equals(bytes)).toBe(true);
  });

  it("leaves no half of a file behind when a piece cannot be written", async () => {
    const { files, disk, calls } = pieceFiles(1);
    const { blob } = videoOf(WRITE_PIECE_BYTES * 2 + 10);
    expect(await writeInPieces(files, "/vault/a/film.mp4", blob)).toBe(false);
    expect(calls).toEqual([`write ${WRITE_PIECE_BYTES}`, `append ${WRITE_PIECE_BYTES}`, "delete /vault/a/film.mp4"]);
    expect(disk.has("/vault/a/film.mp4")).toBe(false);
  });

  it("removes nothing when not even the first piece was written", async () => {
    const { files, calls } = pieceFiles(0);
    const { blob } = videoOf(WRITE_PIECE_BYTES + 10);
    expect(await writeInPieces(files, "/vault/a/film.mp4", blob)).toBe(false);
    expect(calls).toEqual([`write ${WRITE_PIECE_BYTES}`]);
  });

  it("writes the file whole where the app cannot add to a file", async () => {
    const { files, disk, calls } = pieceFiles();
    delete files.appendBinaryFile;
    const size = WRITE_PIECE_BYTES + 99;
    const { blob, bytes } = videoOf(size);
    expect(await writeInPieces(files, "/vault/a/film.mp4", blob)).toBe(true);
    expect(calls).toEqual([`write ${size}`]);
    expect(disk.get("/vault/a/film.mp4")!.equals(bytes)).toBe(true);
  });
});

describe("saveImages with video and sound", () => {
  it("copies a dropped video into the attachment folder and links it like a picture", async () => {
    const { files, calls } = fakeFiles();
    const links = await saveImages(files, "/vault", "attachments", [
      { path: "/home/me/Videos/Holiday film.mp4" },
      { path: "/home/me/Music/tune.mp3" },
    ]);
    expect(links).toEqual(["![](attachments/Holiday-film.mp4)", "![](attachments/tune.mp3)"]);
    expect(calls.at(-1)).toBe("copy /home/me/Music/tune.mp3 -> /vault/attachments/tune.mp3");
  });

  it("saves a video the page was handed, piece by piece", async () => {
    const { files, disk } = pieceFiles();
    const { blob, bytes } = videoOf(WRITE_PIECE_BYTES + 500);
    const links = await saveImages(files, "/vault", "attachments", [{ name: "screen capture.webm", file: blob }]);
    expect(links).toEqual(["![](attachments/screen-capture.webm)"]);
    expect(disk.get("/vault/attachments/screen-capture.webm")!.equals(bytes)).toBe(true);
  });

  it("writes no link for a video that could not be saved", async () => {
    const { files } = pieceFiles(1);
    const { blob } = videoOf(WRITE_PIECE_BYTES + 500);
    expect(await saveImages(files, "/vault", "attachments", [{ name: "film.mp4", file: blob }])).toEqual([]);
  });

  it("gives two videos of one name, pasted at the same moment, a file each", async () => {
    const { files, disk } = pieceFiles();
    const first = videoOf(WRITE_PIECE_BYTES * 2 + 500);
    const second = videoOf(WRITE_PIECE_BYTES * 2 + 900);
    second.bytes.fill(9, 100, 5000);
    const other = new Blob([new Uint8Array(second.bytes)], { type: "video/mp4" });
    // Neither is in the folder yet when the other one looks for a free name.
    const links = await Promise.all([
      saveImages(files, "/vault", "attachments", [{ name: "Film.mp4", file: first.blob }]),
      saveImages(files, "/vault", "attachments", [{ name: "film.mp4", file: other }]),
    ]);
    expect(links).toEqual([["![](attachments/Film.mp4)"], ["![](attachments/film-1.mp4)"]]);
    expect(disk.get("/vault/attachments/Film.mp4")!.equals(first.bytes)).toBe(true);
    expect(disk.get("/vault/attachments/film-1.mp4")!.equals(second.bytes)).toBe(true);
  });

  it("gives the name back once the file is written, or could not be", async () => {
    const failing = pieceFiles(1);
    const { blob } = videoOf(WRITE_PIECE_BYTES + 500);
    expect(await saveImages(failing.files, "/vault", "attachments", [{ name: "again.mp4", file: blob }])).toEqual([]);
    const { files } = pieceFiles();
    expect(await saveImages(files, "/vault", "attachments", [{ name: "again.mp4", file: blob }])).toEqual(["![](attachments/again.mp4)"]);
  });
});

describe("imageInsertion", () => {
  const stateAt = (doc: string, anchor: number, head = anchor) =>
    EditorState.create({ doc, selection: EditorSelection.single(anchor, head) });
  const apply = (state: EditorState, links: string[], options: { at?: number; ownLine: boolean }) => {
    const spec = imageInsertion(state, links, options);
    if (!spec) return null;
    const next = state.update(spec).state;
    return { doc: next.doc.toString(), cursor: next.selection.main.head };
  };

  it("writes nothing for no pictures", () => {
    expect(imageInsertion(stateAt("abc", 1), [], { ownLine: true })).toBeNull();
  });

  it("puts the cursor on a new line below a picture that ends its line", () => {
    const result = apply(stateAt("one\n\nthree", 4), ["![](a/x.png)"], { ownLine: true });
    expect(result).toEqual({ doc: "one\n![](a/x.png)\n\nthree", cursor: 17 });
  });

  it("does so at the end of the note too", () => {
    const result = apply(stateAt("one", 3), ["![](a/x.png)"], { ownLine: true });
    expect(result).toEqual({ doc: "one![](a/x.png)\n", cursor: 16 });
  });

  it("keeps a picture in the middle of a line inside it", () => {
    const result = apply(stateAt("see  here", 4), ["![](a/x.png)"], { ownLine: true });
    expect(result).toEqual({ doc: "see ![](a/x.png) here", cursor: 16 });
  });

  it("treats spaces before the end of the line as the end", () => {
    const result = apply(stateAt("one  \ntwo", 3), ["![](a/x.png)"], { ownLine: true });
    expect(result).toEqual({ doc: "one![](a/x.png)\n  \ntwo", cursor: 16 });
  });

  it("replaces the selection", () => {
    const result = apply(stateAt("one OLD two", 4, 7), ["![](a/x.png)"], { ownLine: true });
    expect(result).toEqual({ doc: "one ![](a/x.png) two", cursor: 16 });
  });

  it("writes several pictures one to a line", () => {
    const result = apply(stateAt("", 0), ["![](a/1.png)", "![](a/2.png)"], { ownLine: true });
    expect(result).toEqual({ doc: "![](a/1.png)\n![](a/2.png)\n", cursor: 26 });
  });

  it("goes in at the place given, not at the cursor, and leaves the selection's text alone", () => {
    const result = apply(stateAt("one OLD two\nlast", 4, 7), ["![](a/x.png)"], { at: 16, ownLine: true });
    expect(result).toEqual({ doc: "one OLD two\nlast![](a/x.png)\n", cursor: 29 });
  });

  it("keeps a place that is past the end inside the note", () => {
    const result = apply(stateAt("one", 0), ["![](a/x.png)"], { at: 999, ownLine: false });
    expect(result).toEqual({ doc: "one![](a/x.png)", cursor: 15 });
  });

  it("leaves the cursor behind the link where no pictures are shown", () => {
    const result = apply(stateAt("one\n\nthree", 4), ["![](a/x.png)"], { ownLine: false });
    expect(result).toEqual({ doc: "one\n![](a/x.png)\nthree", cursor: 16 });
  });
});
