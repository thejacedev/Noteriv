import { describe, expect, it } from "vitest";
import { recentFiles, rememberFile, renameRecentFiles } from "../recent-files";

function store(text: string | null = null) {
  let kept = text;
  let writes = 0;
  return {
    getItem: () => kept,
    setItem: (_key: string, value: string) => {
      kept = value;
      writes++;
    },
    writes: () => writes,
  };
}

const VAULT = "/home/me/Notes";

describe("the files last opened", () => {
  it("have the newest first, each once, for each vault by itself", () => {
    const s = store();
    for (const file of ["A.md", "Work/B.md", "A.md"]) rememberFile(s, VAULT, `${VAULT}/${file}`);
    rememberFile(s, "/home/me/Notes-old", "/home/me/Notes-old/C.md");
    expect(recentFiles(s, VAULT)).toEqual(["A.md", "Work/B.md"]);
    expect(recentFiles(s, "/home/me/Notes-old")).toEqual(["C.md"]);
    expect(recentFiles(s, "/home/me/Other")).toEqual([]);
  });

  it("leave out a file from outside the vault, and write nothing when nothing changes", () => {
    const s = store();
    rememberFile(s, VAULT, "/home/me/Notes-old/C.md");
    rememberFile(s, VAULT, "/tmp/x.md");
    expect(s.writes()).toBe(0);
    rememberFile(s, VAULT, `${VAULT}/A.md`);
    rememberFile(s, VAULT, `${VAULT}/A.md`);
    expect(s.writes()).toBe(1);
  });

  it("are fifty at most", () => {
    const s = store();
    for (let i = 0; i < 60; i++) rememberFile(s, VAULT, `${VAULT}/${i}.md`);
    expect(recentFiles(s, VAULT)).toHaveLength(50);
    expect(recentFiles(s, VAULT)[0]).toBe("59.md");
  });

  it("follow a file or a folder that is renamed", () => {
    const s = store();
    for (const file of ["Work/B.md", "Workshop/C.md", "A.md"]) rememberFile(s, VAULT, `${VAULT}/${file}`);
    renameRecentFiles(s, VAULT, `${VAULT}/Work`, `${VAULT}/Jobs`);
    renameRecentFiles(s, VAULT, `${VAULT}/A.md`, `${VAULT}/Jobs/A2.md`);
    expect(recentFiles(s, VAULT)).toEqual(["Jobs/A2.md", "Workshop/C.md", "Jobs/B.md"]);
  });

  it("are the same on Windows, whichever way a path is written", () => {
    const s = store();
    const vault = "C:\\Notes";
    rememberFile(s, vault, "C:\\Notes\\Work\\B.md");
    rememberFile(s, vault, "C:\\Notes/Work/B.md");
    renameRecentFiles(s, vault, "C:\\Notes\\Work", "C:\\Notes\\Jobs");
    expect(recentFiles(s, vault)).toEqual(["Jobs/B.md"]);
  });

  it("are none when what was kept cannot be read", () => {
    for (const text of ["not json", "[]", "null", '{"/home/me/Notes":"A.md"}']) expect(recentFiles(store(text), VAULT)).toEqual([]);
    expect(recentFiles(store('{"/home/me/Notes":["A.md",5,null]}'), VAULT)).toEqual(["A.md"]);
  });
});
