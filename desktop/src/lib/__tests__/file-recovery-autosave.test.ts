import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSnapshots, noteAutosaved, saveSnapshot, snapshotBeforeAutosave, snapshotBeforeRestore } from "../file-recovery";
import { savedVersions } from "../version-history";

const VAULT = "/v";
const MINUTE = 60_000;
let files: Map<string, string>;
let disk: string;
let n = 0;
let note: string;

beforeEach(() => {
  files = new Map();
  disk = "";
  note = `${VAULT}/Note ${++n}.md`;
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 1, 10, 0) });
  vi.stubGlobal("window", {
    electronAPI: {
      createDir: async () => true,
      readFile: async (path: string) => files.get(path) ?? null,
      writeFile: async (path: string, text: string) => { files.set(path, text); return true; },
      deleteFile: async (path: string) => files.delete(path),
      readDir: async (dir: string) => [...files.keys()].filter((p) => p.startsWith(`${dir}/`)).map((path) => ({ name: path.slice(dir.length + 1), path, isDirectory: false })),
    },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** What Ctrl+S does, and what autosave does. */
const save = async (text: string) => { await saveSnapshot(VAULT, note, disk); disk = text; };
const autosave = async (text: string) => { await snapshotBeforeAutosave(VAULT, note, disk); disk = text; noteAutosaved(note, text); };
const minutes = (time: number | null) => (time === null ? null : (time - Date.UTC(2026, 0, 1, 10, 0)) / MINUTE);
const list = async () => savedVersions(await getSnapshots(VAULT, note), disk).map((v) => [minutes(v.time), v.text]);

describe("what autosave writes over", () => {
  it("is kept when it was saved by hand, with the times right", async () => {
    disk = "A";
    await save("B");
    pass(30 * MINUTE);
    await autosave("C");
    pass(30 * MINUTE);
    await save("D");
    expect(await list()).toEqual([[60, "D"], [30, "C"], [0, "B"], [null, "A"]]);
  });

  it("is kept every ten minutes while a note is being written", async () => {
    disk = "start";
    for (let i = 1; i <= 80; i++) {
      await autosave(`text ${i}`);
      pass(MINUTE / 2);
    }
    expect((await getSnapshots(VAULT, note)).map((s) => s.content)).toEqual(["text 60", "text 40", "text 20", "start"]);
  });

  it("is kept once while the file cannot be written", async () => {
    disk = "in the file";
    for (let i = 0; i < 60; i++) {
      await snapshotBeforeAutosave(VAULT, note, disk);
      pass(MINUTE / 2);
    }
    expect((await getSnapshots(VAULT, note)).map((s) => s.content)).toEqual(["in the file"]);
  });

  it("is kept on a later try when the disk was full at first", async () => {
    disk = "in the file";
    const write = window.electronAPI.writeFile;
    window.electronAPI.writeFile = async () => false;
    await snapshotBeforeAutosave(VAULT, note, disk);
    window.electronAPI.writeFile = write;
    pass(MINUTE / 2);
    await snapshotBeforeAutosave(VAULT, note, disk);
    expect((await getSnapshots(VAULT, note)).map((s) => s.content)).toEqual(["in the file"]);
  });

  it("is kept when the note was changed from outside in between", async () => {
    disk = "start";
    await autosave("mine");
    pass(MINUTE);
    disk = "from another device";
    await autosave("mine again");
    expect((await getSnapshots(VAULT, note)).map((s) => s.content)).toEqual(["from another device", "start"]);
  });
});

describe("a version that is restored", () => {
  it("leaves the text it replaced in the list, saved or not", async () => {
    disk = "old";
    await autosave("an hour of work");
    pass(MINUTE);
    // Nothing is waiting to be saved: the file has it all.
    await snapshotBeforeRestore(VAULT, note, disk, disk);
    await autosave("old");
    expect((await list()).map(([, text]) => text)).toEqual(["old", "an hour of work", "old"]);

    pass(MINUTE);
    await snapshotBeforeRestore(VAULT, note, disk, "old, and typed since");
    await autosave("an hour of work");
    expect((await list()).map(([, text]) => text)).toEqual(["an hour of work", "old, and typed since", "old", "an hour of work", "old"]);
  });

  it("does not put the file's text in the list twice", async () => {
    disk = "saved";
    await snapshotBeforeRestore(VAULT, note, disk, "typed");
    pass(MINUTE);
    await save("older");
    expect((await getSnapshots(VAULT, note)).map((s) => s.content)).toEqual(["typed", "saved"]);
  });
});
