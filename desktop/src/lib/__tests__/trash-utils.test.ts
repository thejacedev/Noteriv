import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupOldTrash, emptyTrash, freeName, listTrash, permanentDelete, restoreFile, trashFile } from "../trash-utils";

/** The file commands the trash uses, over files kept in memory. */
function fakeFiles(initial: Record<string, string>) {
  const files = new Map(Object.entries(initial));
  // Each file's modified time: a write gives a new one, a move keeps it.
  let clock = 1_700_000_000_000;
  const mtimes = new Map([...files.keys()].map((path) => [path, ++clock]));
  const folders: string[] = [];
  const sep = (path: string) => (/^[A-Za-z]:/.test(path) ? "\\" : "/");
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const api = {
    createDir: async (path: string) => {
      folders.push(path);
      return true;
    },
    readFile: async (path: string) => files.get(path) ?? null,
    writeFile: async (path: string, content: string) => {
      files.set(path, content);
      mtimes.set(path, ++clock);
      return true;
    },
    deleteFile: async (path: string) => {
      mtimes.delete(path);
      return files.delete(path);
    },
    // Replaces what is at `to`, as a rename does on Linux and macOS.
    rename: async (from: string, to: string) => {
      await tick();
      const content = files.get(from);
      if (content === undefined) return false;
      files.delete(from);
      files.set(to, content);
      mtimes.set(to, mtimes.get(from)!);
      mtimes.delete(from);
      return true;
    },
    // What is directly in a folder, as the app lists it: dot names left out.
    readDir: async (dir: string) => {
      await tick();
      const prefix = `${dir}${sep(dir)}`;
      const seen = new Map<string, boolean>();
      for (const path of files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const [name, ...deeper] = rest.split(/[\\/]/);
        if (!name.startsWith(".")) seen.set(name, deeper.length > 0 || seen.get(name) === true);
      }
      return [...seen].map(([name, isDirectory]) => {
        const path = `${prefix}${name}`;
        return { name, path, isDirectory, mtime: isDirectory ? 0 : mtimes.get(path) };
      });
    },
  };
  return { files, folders, mtimes, api };
}

const scope = globalThis as { window?: unknown };
const before = scope.window;
const V = "/home/me/vault";

describe("the app's own trash", () => {
  let fake: ReturnType<typeof fakeFiles>;

  const use = (initial: Record<string, string>) => {
    fake = fakeFiles(initial);
    scope.window = { electronAPI: fake.api };
  };

  beforeEach(() => use({}));
  afterEach(() => {
    scope.window = before;
  });

  it("moves a deleted note to the vault's .trash under its own name", async () => {
    use({ [`${V}/Projects/Plan.md`]: "text" });
    expect(await trashFile(V, `${V}/Projects/Plan.md`)).toBe(true);

    expect(fake.files.has(`${V}/Projects/Plan.md`)).toBe(false);
    expect(fake.files.get(`${V}/.trash/Plan.md`)).toBe("text");
    // Where it was is noted in the app's folder, not in the trash.
    const note = JSON.parse(fake.files.get(`${V}/.noteriv/trash-info/Plan.md.json`)!);
    expect(note.originalPath).toBe(`${V}/Projects/Plan.md`);
    // The file's own modified time, which the move kept.
    expect(note.mtime).toBe(fake.mtimes.get(`${V}/.trash/Plan.md`));

    const [item] = await listTrash(V);
    expect(item.fileName).toBe("Plan.md");
    expect(item.originalPath).toBe(`${V}/Projects/Plan.md`);
    expect(item.noted).toBe(true);
    expect(item.deletedAt).not.toBe("");
  });

  it("gives a second note of the same name a number", async () => {
    use({ [`${V}/A/Plan.md`]: "a", [`${V}/B/Plan.md`]: "b" });
    await trashFile(V, `${V}/A/Plan.md`);
    await trashFile(V, `${V}/B/Plan.md`);
    expect(fake.files.get(`${V}/.trash/Plan.md`)).toBe("a");
    expect(fake.files.get(`${V}/.trash/Plan 1.md`)).toBe("b");
    const items = await listTrash(V);
    expect(items.map((i) => i.originalPath).sort()).toEqual([`${V}/A/Plan.md`, `${V}/B/Plan.md`]);
  });

  it("keeps both of two notes of one name deleted together", async () => {
    use({ [`${V}/A/Plan.md`]: "a", [`${V}/B/Plan.md`]: "b", [`${V}/C/Plan.md`]: "c" });
    // As "Delete 3 files" does: all at once, without waiting for each.
    const done = await Promise.all([`${V}/A/Plan.md`, `${V}/B/Plan.md`, `${V}/C/Plan.md`].map((p) => trashFile(V, p)));
    expect(done).toEqual([true, true, true]);
    const kept = ["Plan.md", "Plan 1.md", "Plan 2.md"].map((n) => fake.files.get(`${V}/.trash/${n}`)).sort();
    expect(kept).toEqual(["a", "b", "c"]);
    expect((await listTrash(V)).every((i) => i.noted)).toBe(true);
  });

  it("never clears a file it is not sure it trashed", async () => {
    // Noteriv trashed a Plan.md in October; the trash was then emptied by
    // hand, and Obsidian has just put another Plan.md there.
    use({
      [`${V}/.noteriv/trash-info/Plan.md.json`]: JSON.stringify({
        originalPath: `${V}/Old/Plan.md`, deletedAt: "2026-10-01T10:00:00.000Z", fileName: "Plan.md", mtime: 1_600_000_000_000,
      }),
      [`${V}/.trash/Plan.md`]: "obsidian's",
    });
    const [item] = await listTrash(V);
    expect(item.noted).toBe(false);

    expect(await cleanupOldTrash(V, 30)).toBe(0);
    expect(fake.files.get(`${V}/.trash/Plan.md`)).toBe("obsidian's");
  });

  it("keeps the folder of a file whose time changed in the trash", async () => {
    use({ [`${V}/Projects/Plan.md`]: "plan" });
    await trashFile(V, `${V}/Projects/Plan.md`);
    // As Git does when a pull replays the commit that holds it.
    await fake.api.writeFile(`${V}/.trash/Plan.md`, "plan");
    const [item] = await listTrash(V);
    expect(item.noted).toBe(false);
    expect(item.originalPath).toBe(`${V}/Projects/Plan.md`);
    expect(item.deletedAt).not.toBe("");
    expect(await cleanupOldTrash(V, -1)).toBe(0);
    expect(await restoreFile(V, item.id)).toBe(true);
    expect(fake.files.get(`${V}/Projects/Plan.md`)).toBe("plan");
    expect(fake.files.has(`${V}/.noteriv/trash-info/Plan.md.json`)).toBe(false);
  });

  it("keeps a new note whose file is not there yet, and clears an old one", async () => {
    const fresh = new Date().toISOString();
    use({
      [`${V}/.noteriv/trash-info/Coming.md.json`]: JSON.stringify({ originalPath: `${V}/Coming.md`, deletedAt: fresh, fileName: "Coming.md", mtime: 5 }),
      [`${V}/.noteriv/trash-info/Gone.md.json`]: JSON.stringify({ originalPath: `${V}/Gone.md`, deletedAt: "2026-12-01T10:00:00.000Z", fileName: "Gone.md", mtime: 5 }),
    });
    await cleanupOldTrash(V, 30);
    expect(fake.files.has(`${V}/.noteriv/trash-info/Coming.md.json`)).toBe(true);
    expect(fake.files.has(`${V}/.noteriv/trash-info/Gone.md.json`)).toBe(false);
  });

  it("does the same for a note on Windows", async () => {
    const vault = "D:\\a\\_temp\\vault";
    const note = `${vault}\\Projects\\A-crlf.md`;
    use({ [note]: "one\r\ntwo\r\n" });
    expect(await trashFile(vault, note)).toBe(true);
    expect(fake.files.get(`${vault}\\.trash\\A-crlf.md`)).toBe("one\r\ntwo\r\n");

    const [item] = await listTrash(vault);
    expect(item.fileName).toBe("A-crlf.md");
    expect(item.originalPath).toBe(note);
  });

  it("puts a note back where it was", async () => {
    const vault = "D:\\a\\_temp\\vault";
    const note = `${vault}\\Projects\\A-crlf.md`;
    use({ [note]: "one\r\ntwo\r\n" });
    await trashFile(vault, note);
    const [item] = await listTrash(vault);

    expect(await restoreFile(vault, item.id)).toBe(true);
    expect(fake.files.get(note)).toBe("one\r\ntwo\r\n");
    // Its folder is made again first, in case it was deleted too.
    expect(fake.folders).toContain(`${vault}\\Projects`);
    expect(await listTrash(vault)).toEqual([]);
    expect(fake.files.has(`${vault}\\.noteriv\\trash-info\\A-crlf.md.json`)).toBe(false);
  });

  it("keeps a note that is there now and restores beside it", async () => {
    use({ [`${V}/Plan.md`]: "old" });
    await trashFile(V, `${V}/Plan.md`);
    fake.files.set(`${V}/Plan.md`, "new");
    const [item] = await listTrash(V);
    expect(await restoreFile(V, item.id)).toBe(true);
    expect(fake.files.get(`${V}/Plan.md`)).toBe("new");
    expect(fake.files.get(`${V}/Plan 1.md`)).toBe("old");
  });

  it("lists what Obsidian and the phone put in .trash, and leaves it to them", async () => {
    use({
      [`${V}/.trash/From Obsidian.md`]: "o",
      [`${V}/.trash/1797600000000_From phone.md`]: "p",
    });
    const items = await listTrash(V);
    const obsidian = items.find((i) => i.fileName === "From Obsidian.md")!;
    const phone = items.find((i) => i.fileName === "From phone.md")!;
    expect(obsidian.deletedAt).toBe("");
    expect(obsidian.originalPath).toBe(`${V}/From Obsidian.md`);
    expect(phone.deletedAt).toBe(new Date(1797600000000).toISOString());
    expect(obsidian.noted || phone.noted).toBe(false);

    // Never cleared on their own, however old.
    expect(await cleanupOldTrash(V, 0)).toBe(0);
    expect(fake.files.size).toBe(2);

    expect(await restoreFile(V, phone.id)).toBe(true);
    expect(fake.files.get(`${V}/From phone.md`)).toBe("p");
  });

  it("still lists, restores and clears the trash of earlier versions", async () => {
    const old = `${V}/.noteriv/trash`;
    const when = "2026-11-01T10:00:00.000Z";
    use({
      [`${old}/1761991200000-Plan.md`]: "app",
      [`${old}/1761991200000-Plan.md.meta.json`]: JSON.stringify({ originalPath: `${V}/Projects/Plan.md`, deletedAt: when, fileName: "Plan.md" }),
      // The MCP server names the file "<id>.md" and writes the path inside the vault.
      [`${old}/1761991200001-Idea.md`]: "mcp",
      [`${old}/1761991200001-Idea.meta.json`]: JSON.stringify({ originalPath: "Ideas/Idea.md", deletedAt: when, fileName: "Idea.md" }),
    });
    const items = await listTrash(V);
    expect(items.map((i) => i.originalPath).sort()).toEqual([`${V}/Ideas/Idea.md`, `${V}/Projects/Plan.md`]);

    const plan = items.find((i) => i.fileName === "Plan.md")!;
    expect(await restoreFile(V, plan.id)).toBe(true);
    expect(fake.files.get(`${V}/Projects/Plan.md`)).toBe("app");

    // Older than 30 days: cleared.
    expect(await cleanupOldTrash(V, 30)).toBe(1);
    expect(await listTrash(V)).toEqual([]);
  });

  it("clears only what this app trashed, after the days given", async () => {
    use({ [`${V}/Plan.md`]: "x", [`${V}/.trash/Other.md`]: "o" });
    await trashFile(V, `${V}/Plan.md`);
    expect(await cleanupOldTrash(V, 30)).toBe(0);
    expect(await cleanupOldTrash(V, -1)).toBe(1);
    expect([...fake.files.keys()]).toEqual([`${V}/.trash/Other.md`]);
  });

  it("deletes one for good, or empties it all", async () => {
    use({ [`${V}/A.md`]: "a", [`${V}/B.md`]: "b", [`${V}/.trash/C.md`]: "c" });
    await trashFile(V, `${V}/A.md`);
    await trashFile(V, `${V}/B.md`);
    const a = (await listTrash(V)).find((i) => i.fileName === "A.md")!;
    expect(await permanentDelete(V, a.id)).toBe(true);
    expect(fake.files.has(`${V}/.trash/A.md`) || fake.files.has(`${V}/.noteriv/trash-info/A.md.json`)).toBe(false);
    await emptyTrash(V);
    expect(fake.files.size).toBe(0);
  });

  it("numbers a taken name", () => {
    const taken = new Set(["plan.md", "plan 1.md"]);
    expect(freeName("Plan.md", (c) => taken.has(c.toLowerCase()))).toBe("Plan 2.md");
    expect(freeName("Notes", () => false)).toBe("Notes");
    expect(freeName(".env", (c) => c === ".env")).toBe(".env 1");
  });
});
