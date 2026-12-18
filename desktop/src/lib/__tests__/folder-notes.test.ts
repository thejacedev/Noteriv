import { describe, expect, it } from "vitest";
import { existingFolderNote, folderNoteKeys, folderNotePath, folderNoteRename, isFolderNote } from "../folder-notes";

describe("folderNotePath", () => {
  it("is the note inside the folder named after it", () => {
    expect(folderNotePath("/v/Projects")).toBe("/v/Projects/Projects.md");
  });

  it("is written with backslashes on Windows", () => {
    expect(folderNotePath("C:\\Notes\\Projects")).toBe("C:\\Notes\\Projects\\Projects.md");
  });
});

describe("folderNoteKeys", () => {
  const keys = folderNoteKeys([
    "/v/Projects/Projects.md",
    "/v/Projects/Plan.md",
    "/v/Top.md",
    "C:\\Notes\\Work\\Work.md",
    "/v/Old/old.md",
  ]);

  it("finds the notes named after their folder", () => {
    expect(existingFolderNote("/v/Projects", keys)).toBe("/v/Projects/Projects.md");
    expect(existingFolderNote("C:\\Notes\\Work", keys)).toBe("C:\\Notes\\Work\\Work.md");
  });

  it("finds none for a folder without one", () => {
    expect(existingFolderNote("/v/Plan", keys)).toBeNull();
    expect(existingFolderNote("/v/Other", keys)).toBeNull();
  });

  it("goes by the exact name", () => {
    expect(existingFolderNote("/v/Old", keys)).toBeNull();
  });
});

describe("folderNoteRename", () => {
  it("renames the note with its folder", () => {
    expect(folderNoteRename("/v/Old", "/v/New")).toEqual({ from: "/v/New/Old.md", to: "/v/New/New.md" });
  });

  it("does nothing when the name stays", () => {
    expect(folderNoteRename("/v/a/Same", "/v/b/Same")).toBeNull();
  });
});

describe("isFolderNote", () => {
  it("knows a folder's own note from its other notes", () => {
    expect(isFolderNote("/v/Projects/Projects.md", "/v/Projects")).toBe(true);
    expect(isFolderNote("/v/Projects/Plan.md", "/v/Projects")).toBe(false);
    expect(isFolderNote("/v/Projects/Sub/Projects.md", "/v/Projects")).toBe(false);
  });
});
