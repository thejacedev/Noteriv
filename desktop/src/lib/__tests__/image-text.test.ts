import { EditorState } from "@codemirror/state";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { inlineReplacements } from "../../components/markdown/line-decorations";
import { registerInlineRenderer } from "../../components/markdown/registry";
import { addressFor, imageAddress, imageAlt, imageChange, imagePlace, MAX_EMBEDDED_BYTES, type ImageApp } from "../image-text";
import { notePathFacet } from "../note-path";
import { registerTestRenderers } from "./markdown-test-renderers";

beforeAll(async () => {
  // What the picture renderer asks of a page as it is loaded.
  vi.stubGlobal("document", { addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] });
  vi.useFakeTimers({ toFake: ["setInterval"] });
  registerTestRenderers();
  registerInlineRenderer((await import("../../components/markdown/renderers/images")).imageRenderer);
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

const VAULT = "/vault";
const NOTE = "/vault/Plan.md";

/** What is on the disk, as Base64, and what was asked of the app. */
let files: Map<string, string>;
let asked: string[];
let sizes: Map<string, number>;

const app: ImageApp = {
  createDir: async () => true,
  readDir: async (dir) => [...files.keys()].filter((path) => path.startsWith(`${dir}/`)).map((path) => ({ name: path.slice(dir.length + 1) })),
  copyFile: async (from, to) => { const data = files.get(from); if (data === undefined) return false; files.set(to, data); return true; },
  writeBinaryFile: async (path, data) => { files.set(path, data); return true; },
  readBinaryFile: async (path) => { asked.push(path); return files.get(path) ?? null; },
  readBinaryChunk: async (path) => (files.has(path) ? { base64: "", size: sizes.get(path) ?? 3 } : null),
  webFetchImage: async (url) => {
    asked.push(url);
    return url.endsWith(".png")
      ? { ok: true, error: null, mime: "image/png", base64: "AAAA" }
      : { ok: false, error: "There is no image at this address.", mime: "", base64: "" };
  },
};
const ask = (address: string, options: { picked?: boolean; embed?: boolean; vault?: string; note?: string } = {}) =>
  addressFor(
    { address, picked: options.picked ?? false, embed: options.embed ?? false },
    app,
    "vault" in options ? options.vault : VAULT,
    options.note ?? NOTE,
    (path) => (path.startsWith("nowhere") ? null : `${VAULT}/${path}`)
  );

beforeEach(() => {
  files = new Map([["/home/me/red photo.png", "UkVE"], ["/vault/pictures/blue.jpg", "QkxVRQ=="]]);
  asked = [];
  sizes = new Map();
});

/** A note with `|` where the cursor is, or `|` at each end of the selection. */
function note(marked: string, path = NOTE): EditorState {
  const [before, selected, after] = marked.split("|");
  const doc = after === undefined ? before + selected : before + selected + after;
  const anchor = before.length;
  return EditorState.create({
    doc,
    selection: { anchor, head: after === undefined ? anchor : anchor + selected.length },
    extensions: notePathFacet.of(path),
  });
}

/** The note after the dialog added a picture, with the cursor as `|`. */
function added(state: EditorState, alt: string, address: string, live = true): string {
  const change = imageChange(state, imagePlace(state), alt, address, live);
  if (!change) throw new Error("not added");
  const after = state.update(change).state;
  const at = after.selection.main.head;
  return `${after.sliceDoc(0, at)}|${after.sliceDoc(at)}`;
}

describe("the address of an added image", () => {
  it("is what was typed, written so that it ends where the image ends", async () => {
    expect(await ask(" https://a.b/c.jpg ")).toEqual({ address: "https://a.b/c.jpg" });
    expect(await ask("a.com/c.jpg")).toEqual({ address: "https://a.com/c.jpg" });
    expect(await ask("https://a.b/c_(1).jpg")).toEqual({ address: "https://a.b/c_%281%29.jpg" });
    expect(await ask("pictures/my photo.jpg")).toEqual({ address: "pictures/my%20photo.jpg" });
    expect(asked).toEqual([]);
  });

  it("is missing when nothing was typed", async () => {
    expect(await ask("  ")).toEqual({ error: "Enter an address or select a file." });
  });

  it("is the copy of a file from outside the vault", async () => {
    expect(await ask("/home/me/red photo.png", { picked: true })).toEqual({ address: "attachments/red-photo.png" });
    expect(files.get("/vault/attachments/red-photo.png")).toBe("UkVE");
  });

  it("is the file itself when it is in the vault", async () => {
    const before = files.size;
    expect(await ask("/vault/pictures/blue.jpg", { picked: true })).toEqual({ address: "pictures/blue.jpg" });
    expect(files.size).toBe(before);
  });

  it("is a full path for a note from outside the vault", async () => {
    expect(await ask("/home/me/red photo.png", { picked: true, note: "/home/me/a.md" })).toEqual({ address: "/vault/attachments/red-photo.png" });
  });

  it("says why there is none", async () => {
    expect(await ask("/gone.png", { picked: true })).toEqual({ error: "The image could not be copied into the vault." });
    expect(await ask("/home/me/red photo.png", { picked: true, vault: undefined })).toMatchObject({ error: expect.stringContaining("no vault open") });
  });
});

describe("an image stored in the note", () => {
  it("is a file that was picked, which is not copied", async () => {
    const before = files.size;
    expect(await ask("/home/me/red photo.png", { picked: true, embed: true })).toEqual({ address: "data:image/png;base64,UkVE" });
    expect(await ask("/vault/pictures/blue.jpg", { picked: true, embed: true, vault: undefined })).toEqual({ address: "data:image/jpeg;base64,QkxVRQ==" });
    expect(files.size).toBe(before);
  });

  it("is a file in the vault whose path was typed", async () => {
    expect(await ask("pictures/blue.jpg", { embed: true })).toEqual({ address: "data:image/jpeg;base64,QkxVRQ==" });
    for (const path of ["pictures/green.jpg", "nowhere.png"]) {
      expect(await ask(path, { embed: true })).toEqual({ error: "There is no image at this path in the vault." });
    }
  });

  it("is loaded from the web", async () => {
    expect(await ask("a.com/c.png", { embed: true })).toEqual({ address: "data:image/png;base64,AAAA" });
    expect(await ask("https://a.b/page", { embed: true })).toEqual({ error: "There is no image at this address." });
    expect(asked).toEqual(["https://a.com/c.png", "https://a.b/page"]);
  });

  it("is what was pasted as one", async () => {
    expect(await ask("data:image/png;base64,AAAA", { embed: true })).toEqual({ address: "data:image/png;base64,AAAA" });
    expect(asked).toEqual([]);
  });

  it("is not read when it is too large", async () => {
    sizes.set("/home/me/red photo.png", MAX_EMBEDDED_BYTES + 1);
    expect(await ask("/home/me/red photo.png", { picked: true, embed: true })).toMatchObject({ error: expect.stringContaining("up to 10.0 MB") });
    expect(asked).toEqual([]);
    expect(await ask("/home/me/red photo.png", { picked: true })).toEqual({ address: "attachments/red-photo.png" });
  });
});

describe("the image in the note", () => {
  it("goes to the cursor, with a new line below it where it is shown", () => {
    expect(added(note("a\n|\nb"), "Red", "x.png")).toBe("a\n![Red](x.png)\n|\nb");
    expect(added(note("a\n|\nb"), "Red", "x.png", false)).toBe("a\n![Red](x.png)|\nb");
    expect(added(note("one | two"), "", "x.png")).toBe("one ![](x.png)| two");
  });

  it("takes the place of the selected words, which are its alt text", () => {
    const state = note("see | a red\nsquare | here");
    expect(imagePlace(state)).toMatchObject({ alt: "a red square", address: "" });
    expect(added(state, "a red square", "x.png")).toBe("see  ![a red square](x.png)|  here");
  });

  it("starts with a selected address", () => {
    expect(imagePlace(note("|https://a.b/c.png|"))).toMatchObject({ alt: "", address: "https://a.b/c.png" });
  });

  it("is not put in the middle of another", () => {
    expect(added(note("![one](a.p|ng) x"), "two", "b.png")).toBe("![one](a.png)![two](b.png)| x");
    expect(added(note("|![one](a.png)"), "two", "b.png")).toBe("![two](b.png)|![one](a.png)");
  });

  it("stays in its cell in a table", () => {
    const row = added(note("| a | b |".replace("a", "§").replace(/\|/g, "¦").replace("§", "|")).update({}).state, "Red", "x.png");
    expect(row).toContain("![Red](x.png)");
    const state = EditorState.create({ doc: "| a |  |", selection: { anchor: 6 } });
    expect(added(state, "Red|300", "x.png")).toBe("| a | ![Red\\|300](x.png)| |");
  });

  it("is one image, whatever its alt text holds", () => {
    for (const alt of ["a ] b", "[x](y)", "back\\", "two\nlines", "![a](b)"]) {
      const text = `![${imageAlt(alt)}](${imageAddress("a (b).png")})`;
      const drawn = inlineReplacements(text, 0, { notePath: "" });
      expect(drawn.map((r) => [r.from, r.to, r.className])).toEqual([[0, text.length, "md-image"]]);
    }
  });

  it("has the size that ends its alt text, and no other", () => {
    const size = (alt: string) => /<img [^>]*style="([^"]*)"/.exec(inlineReplacements(`![${imageAlt(alt)}](https://a.b/c.png)`, 0, { notePath: "" })[0].html)?.[1];
    expect(size("Red|300")).toBe("width:300px");
    for (const alt of ["Red", "Red 300", "Red|big", "300|Red"]) expect(size(alt)).toBeUndefined();
  });

  it("follows a note that changed above it, and is not put in another", () => {
    const state = note("a\n|here|\n");
    const place = imagePlace(state);
    const stamped = state.update({ changes: { from: 0, insert: "date\n" } }).state;
    const change = imageChange(stamped, place, "x", "x.png", false);
    expect(stamped.update(change!).state.doc.toString()).toBe("date\na\n![x](x.png)\n");

    expect(imageChange(note("a\n|gone|\n"), place, "x", "x.png", true)).toBeNull();
    expect(imageChange(note("a\n|here|\n", "/vault/Other.md"), place, "x", "x.png", true)).toBeNull();
    expect(imageChange(note("|"), place, "x", "x.png", true)).toBeNull();
  });
});
