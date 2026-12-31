import { describe, expect, it, vi } from "vitest";
import { canMoveInto, folderTargets, matchingFolders, moveMenu, movedInto, movedMessage } from "../move-to-folder";
import { shownMenuItems } from "../menu-items";

const VAULT = "/home/me/Notes";
const targets = folderTargets(VAULT, ["Archive", "Work", "Work/Plans"]);
const labels = (menu: ReturnType<typeof moveMenu>) => (menu.items ?? []).map((i) => (i.separator ? "-" : i.label));

describe("folderTargets", () => {
  it("has the vault itself first, and paths as the file list writes them", () => {
    expect(targets.map((t) => t.path)).toEqual([VAULT, `${VAULT}/Archive`, `${VAULT}/Work`, `${VAULT}/Work/Plans`]);
    expect(folderTargets("C:\\Notes", ["Work/Plans"])[1].path).toBe("C:\\Notes\\Work\\Plans");
  });
});

describe("canMoveInto", () => {
  it("is not for the folder something is in already", () => {
    expect(canMoveInto(`${VAULT}/a.md`, VAULT)).toBe(false);
    expect(canMoveInto(`${VAULT}/a.md`, `${VAULT}/Work`)).toBe(true);
    expect(canMoveInto(`${VAULT}/Work/Plans/a.md`, `${VAULT}/Work`)).toBe(true);
  });

  it("does not move a folder into itself or a folder inside it", () => {
    expect(canMoveInto(`${VAULT}/Work`, `${VAULT}/Work`)).toBe(false);
    expect(canMoveInto(`${VAULT}/Work`, `${VAULT}/Work/Plans`)).toBe(false);
    expect(canMoveInto(`${VAULT}/Work`, `${VAULT}/Workshop`)).toBe(true);
  });
});

describe("movedInto", () => {
  it("leaves out what is there already, and what goes along with its folder", () => {
    expect(movedInto([`${VAULT}/Work/a.md`, `${VAULT}/b.md`], `${VAULT}/Work`)).toEqual([`${VAULT}/b.md`]);
    expect(movedInto([`${VAULT}/Work`, `${VAULT}/Work/a.md`], `${VAULT}/Archive`)).toEqual([`${VAULT}/Work`]);
  });
});

describe("moveMenu", () => {
  const onMove = vi.fn();
  const onMore = vi.fn();
  const menu = (paths: string[], list = targets) => moveMenu({ paths, targets: list, vaultName: "Notes", onMove, onMore });

  it("lists the vault and its folders, with the one the file is in greyed out", () => {
    const made = menu([`${VAULT}/Work/a.md`]);
    expect(labels(made)).toEqual(["Notes", "-", "Archive", "Work", "Work/Plans"]);
    expect(made.items?.filter((i) => i.disabled).map((i) => i.label)).toEqual(["Work"]);
    made.items?.find((i) => i.label === "Work/Plans")?.onClick();
    expect(onMove).toHaveBeenCalledWith(`${VAULT}/Work/Plans`);
  });

  it("only greys a folder out when none of several files would move", () => {
    const made = menu([`${VAULT}/Work/a.md`, `${VAULT}/b.md`]);
    expect(made.items?.some((i) => i.disabled)).toBe(false);
  });

  it("has only the folders at the top when there are many, and a way to the others", () => {
    const many = folderTargets(VAULT, ["Work", ...Array.from({ length: 30 }, (_, i) => `Work/${i}`)]);
    const made = menu([`${VAULT}/a.md`], many);
    expect(labels(made)).toEqual(["Notes", "-", "Work", "-", "Find Another Folder…"]);
    made.items?.[made.items.length - 1].onClick();
    expect(onMore).toHaveBeenCalledOnce();
  });

  it("is no longer than its limit in a vault with many folders at the top", () => {
    const many = folderTargets(VAULT, Array.from({ length: 60 }, (_, i) => `Folder ${i}`));
    expect(menu([`${VAULT}/Work/a.md`], many).items?.length).toBe(1 + 1 + 20 + 2);
  });

  it("is a menu with one row while the folders are not read yet", () => {
    expect(shownMenuItems([menu([`${VAULT}/a/b.md`], folderTargets(VAULT, []))])[0].items?.map((i) => i.label)).toEqual(["Notes"]);
  });
});

describe("matchingFolders", () => {
  it("finds folders by any word of their path, those named like it first", () => {
    const list = folderTargets(VAULT, ["Plans", "Work", "Work/Old plans", "Plans/2026"]);
    expect(matchingFolders(list, "plan", "Notes").map((t) => t.relative)).toEqual(["Plans", "Work/Old plans", "Plans/2026"]);
    expect(matchingFolders(list, "work plan", "Notes").map((t) => t.relative)).toEqual(["Work/Old plans"]);
    expect(matchingFolders(list, "notes", "Notes").map((t) => t.relative)).toEqual([""]);
    expect(matchingFolders(list, " ", "Notes")).toHaveLength(5);
  });
});

describe("movedMessage", () => {
  it("says where the files went, and which one stayed", () => {
    expect(movedMessage(1, [], "Work")).toBe("Moved to “Work”.");
    expect(movedMessage(3, [], "Work")).toBe("3 files moved to “Work”.");
    expect(movedMessage(1, [], "Work", "Updated 2 links in 1 note")).toBe("Moved to “Work”. Updated 2 links in 1 note.");
    expect(movedMessage(0, ["a.md"], "Work")).toBe("“a.md” could not be moved to “Work”: something with that name may be there already.");
    expect(movedMessage(1, ["a.md", "b.md"], "Work")).toContain("2 files could not be moved");
    expect(movedMessage(1, ["a.md", "b.md"], "Work")).toContain("1 other was moved.");
  });
});
