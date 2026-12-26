import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { diffStrings, type HistoryEntry } from "../note-history";
import { gitBlobId, savedVersions, sizeText, versionHistory } from "../version-history";

const blob = (text: string) => createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex");
const commit = (message: string, time: number, text: string): HistoryEntry => ({
  hash: `h-${message}`,
  author: "Me",
  date: new Date(time * 1000).toISOString(),
  message,
  blob: blob(text),
});
const snap = (timestamp: number, content: string) => ({ timestamp: timestamp * 1000, content });
const seconds = (time: number | null) => (time === null ? null : time / 1000);
const rows = (list: Awaited<ReturnType<typeof versionHistory>>) => list.map((v) => [seconds(v.time), v.text ?? v.message]);

describe("the saves of a note", () => {
  it("gives each text the time it was saved at, not the time it was replaced", () => {
    // Opened as "one", then saved as "two" at 10, "three" at 20 and "four" at 30.
    const list = savedVersions([snap(30, "three"), snap(10, "one"), snap(20, "two")], "four");
    expect(list.map((v) => [seconds(v.time), v.text, v.current])).toEqual([
      [30, "four", true],
      [20, "three", false],
      [10, "two", false],
      [null, "one", false],
    ]);
    expect(seconds(list[3].before)).toBe(10);
  });

  it("lists a text once that was saved again without a change", () => {
    const list = savedVersions([snap(10, "a"), snap(20, "b"), snap(30, "b\r\n".trim()), snap(40, "b")], "b");
    expect(list.map((v) => [seconds(v.time), v.text])).toEqual([[10, "b"], [null, "a"]]);
    expect(list[0].current).toBe(true);
  });

  it("has only the note itself when nothing was kept", () => {
    expect(savedVersions([], "x")).toMatchObject([{ time: null, before: null, current: true, size: 1 }]);
  });
});

describe("saves and commits together", () => {
  it("names a text as Git does", async () => {
    expect(await gitBlobId("")).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    expect(await gitBlobId("héllo\n")).toBe(blob("héllo\n"));
  });

  it("leaves out the commits of texts that are listed as saves", async () => {
    const list = await versionHistory(
      [snap(10, "one"), snap(20, "two")],
      "three",
      [commit("sync 3", 22, "three"), commit("sync 2", 12, "two"), commit("sync 1", 5, "one"), commit("first", 1, "zero")]
    );
    // The first save has no time of its own, so it has that of its commit.
    expect(rows(list)).toEqual([[20, "three"], [10, "two"], [5, "one"], [1, "first"]]);
    expect(list.map((v) => [v.kind, v.message])).toEqual([["save", null], ["save", null], ["commit", "sync 1"], ["commit", "first"]]);
  });

  it("keeps an old commit whose text was saved again later", async () => {
    // "one" is from 1 and "two" from 2000 seconds; "one" was put back at 9000 and "two" again at 9001.
    const list = await versionHistory([snap(9000, "two"), snap(9001, "one")], "two", [commit("second", 2000, "two"), commit("first", 1, "one")]);
    expect(list.map((v) => [v.kind, v.message, v.time])).toEqual([
      ["save", null, 9001_000],
      ["save", null, 9000_000],
      ["commit", "second", 2000_000],
      ["commit", "first", 1_000],
    ]);
  });

  it("takes a commit a moment beside its save for that save's", async () => {
    const list = await versionHistory([snap(10.5, "a"), snap(500, "b")], "c", [commit("sync c", 500, "c"), commit("sync b", 510, "b"), commit("sync a", 5, "a")]);
    expect(list.map((v) => v.message)).toEqual([null, null, "sync a"]);
  });

  it("leaves out a commit that only gave the file another name", async () => {
    const list = await versionHistory([], "b", [commit("change", 9, "b"), commit("rename", 5, "a"), commit("first", 1, "a")]);
    expect(list.map((v) => [seconds(v.time), v.message, v.current])).toEqual([[9, "change", true], [1, "first", false]]);
  });

  it("finds a note with Windows line endings under plain ones", async () => {
    const list = await versionHistory([snap(10, "a\r\nb")], "c", [commit("sync", 5, "a\nb")]);
    expect(rows(list)).toEqual([[10, "c"], [5, "a\r\nb"]]);
  });

  it("dates a text that a sync brought by its commit, and keeps the one it replaced", async () => {
    // "mine" was saved at 10, and "phone" came from the phone at 50.
    const list = await versionHistory(
      [snap(10, "start")],
      "phone",
      [commit("from the phone", 50, "phone"), commit("sync", 12, "mine"), commit("first", 2, "start")]
    );
    expect(rows(list)).toEqual([[50, "phone"], [12, "sync"], [2, "start"]]);
  });

  it("keeps the note as it is now on top, and a merge without a text in its place", async () => {
    const merge: HistoryEntry = { hash: "m", author: "Me", date: new Date(15000).toISOString(), message: "merge" };
    const list = await versionHistory([snap(10, "a"), snap(20, "b")], "c", [commit("clock ahead", 99, "x"), merge]);
    expect(rows(list)).toEqual([[20, "c"], [99, "clock ahead"], [15, "merge"], [10, "b"], [null, "a"]]);
  });
});

describe("sizes", () => {
  it("reads like a file manager's", () => {
    expect([sizeText(640), sizeText(1331), sizeText(3 * 1024 * 1024)]).toEqual(["640 B", "1.3 KiB", "3.0 MiB"]);
  });
});

describe("diffStrings", () => {
  const marks = (a: string, b: string) => diffStrings(a, b).map((line) => ({ same: " ", add: "+", remove: "-" })[line.type] + line.text);
  it("keeps what is alike around a change", () => {
    expect(marks("a\nb\nc\nd", "a\nx\nc\nd")).toEqual([" a", "-b", "+x", " c", " d"]);
    expect(marks("a\na", "a\na\na")).toEqual([" a", " a", "+a"]);
    expect(marks("same", "same")).toEqual([" same"]);
    expect(marks("a\nb\nc", "b")).toEqual(["-a", " b", "-c"]);
  });
  it("gives both texts back from its lines, long ones too", () => {
    const old = Array.from({ length: 5000 }, (_, i) => `old ${i}`);
    const now = Array.from({ length: 5000 }, (_, i) => `new ${i}`);
    const lines = diffStrings(["top", ...old, "end"].join("\n"), ["top", ...now, "end"].join("\n"));
    expect(lines.filter((l) => l.type !== "add").map((l) => l.text)).toEqual(["top", ...old, "end"]);
    expect(lines.filter((l) => l.type !== "remove").map((l) => l.text)).toEqual(["top", ...now, "end"]);
  });
});
