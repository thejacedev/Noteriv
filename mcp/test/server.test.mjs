/**
 * The server, driven over MCP's stdio transport the way an assistant uses
 * it, against a scratch vault and a scratch app config (HOME and
 * XDG_CONFIG_HOME point into a temporary folder, so the real Noteriv config
 * is never read).
 *
 *   npm test                          # tests the built index.js
 *   MCP_SERVER=/tmp/try.js npm test   # tests another build
 */

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(process.env.MCP_SERVER || path.join(here, "..", "index.js"));

const OLD_TOOLS = [
  "list_vaults", "get_active_vault", "switch_vault", "set_vault_path",
  "read_note", "write_note", "append_to_note", "delete_note", "rename_note",
  "list_notes", "list_folders", "list_all_files", "search_notes",
  "create_folder", "delete_folder", "get_tags", "get_backlinks", "get_outgoing_links",
  "get_vault_stats", "get_note_info", "create_daily_note", "get_recent_daily_notes",
];

function scratch() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "noteriv-mcp-test-"));
  const home = path.join(root, "home");
  const config = path.join(home, ".config");
  const vault = path.join(root, "Vault");
  fs.mkdirSync(path.join(config, "Noteriv"), { recursive: true });
  fs.mkdirSync(vault, { recursive: true });
  return { root, home, config, vault, settingsFile: path.join(config, "Noteriv", "settings.json") };
}

function put(vault, rel, text) {
  const full = path.join(vault, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
  return full;
}

const read = (vault, rel) => fs.readFileSync(path.join(vault, rel), "utf-8");

async function connect(box, args = [box.vault]) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER, ...args],
    env: { PATH: process.env.PATH, HOME: box.home, XDG_CONFIG_HOME: box.config, APPDATA: box.config },
    stderr: "ignore",
  });
  const client = new Client({ name: "noteriv-mcp-test", version: "1.0.0" });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { text: result.content.map((c) => c.text).join("\n"), error: result.isError === true };
  };
  return { client, call };
}

describe("noteriv-mcp", () => {
  let box;
  let mcp;
  const settings = (value) => fs.writeFileSync(box.settingsFile, JSON.stringify(value, null, 2));

  before(async () => {
    box = scratch();
    mcp = await connect(box);
  });
  after(async () => {
    await mcp.client.close();
    fs.rmSync(box.root, { recursive: true, force: true });
  });

  test("keeps every tool it had, and lists the new ones", async () => {
    const { tools } = await mcp.client.listTools();
    const names = tools.map((t) => t.name);
    for (const old of OLD_TOOLS) assert.ok(names.includes(old), old);
    for (const added of ["create_note", "create_unique_note", "list_trash", "restore_from_trash", "get_properties", "set_property", "delete_property", "list_bookmarks", "add_bookmark", "remove_bookmark", "list_tasks"]) {
      assert.ok(names.includes(added), added);
    }
    assert.equal(names.length, 33);
  });

  test("refuses paths out of the vault and into the app's own folders", async () => {
    put(box.root, "outside.md", "secret");
    for (const bad of ["../outside.md", path.join(box.root, "outside.md"), ".noteriv/bookmarks.json", ".trash/x.md", ".git/config", ".GIT/config", ".Noteriv/x.md", "Sub/../../outside.md"]) {
      const r = await mcp.call("read_note", { path: bad });
      assert.ok(r.error, bad);
      const w = await mcp.call("write_note", { path: bad, content: "x" });
      assert.ok(w.error, bad);
    }
    assert.equal(fs.readFileSync(path.join(box.root, "outside.md"), "utf-8"), "secret");
    assert.ok(!fs.existsSync(path.join(box.vault, ".git")));
    // An absolute path inside the vault is fine.
    put(box.vault, "Inside.md", "in");
    assert.equal((await mcp.call("read_note", { path: path.join(box.vault, "Inside.md") })).text, "in");
  });

  test("delete_note uses the app's trash, which restore_from_trash and the app read", async () => {
    settings({});
    const full = put(box.vault, "Projects/Plan.md", "# Plan\n");
    const r = await mcp.call("delete_note", { path: "Projects/Plan.md" });
    assert.ok(!r.error, r.text);
    assert.ok(!fs.existsSync(full));
    const inTrash = path.join(box.vault, ".trash", "Plan.md");
    assert.equal(fs.readFileSync(inTrash, "utf-8"), "# Plan\n");
    const meta = JSON.parse(fs.readFileSync(path.join(box.vault, ".noteriv", "trash-info", "Plan.md.json"), "utf-8"));
    assert.equal(meta.originalPath, full);
    assert.equal(meta.fileName, "Plan.md");
    // The app ties the note to its file by mtime, in whole milliseconds.
    assert.equal(meta.mtime, Math.floor(fs.statSync(inTrash).mtimeMs));

    // A second Plan.md takes the next free name in the trash.
    put(box.vault, "Projects/Plan.md", "second");
    await mcp.call("delete_note", { path: "Projects/Plan.md" });
    assert.equal(fs.readFileSync(path.join(box.vault, ".trash", "Plan 1.md"), "utf-8"), "second");

    const list = (await mcp.call("list_trash")).text;
    assert.match(list, /Was: Projects\/Plan\.md/);
    // Restore the first; the second is still in the trash.
    put(box.vault, "Projects/Plan.md", "a new one");
    assert.match(list, /^trash:Plan\.md$/m);
    const back = await mcp.call("restore_from_trash", { id: "trash:Plan.md" });
    assert.ok(!back.error, back.text);
    assert.match(back.text, /Projects\/Plan 1\.md/);
    assert.equal(read(box.vault, "Projects/Plan.md"), "a new one");
    assert.equal(read(box.vault, "Projects/Plan 1.md"), "# Plan\n");
    assert.ok(!fs.existsSync(path.join(box.vault, ".noteriv", "trash-info", "Plan.md.json")));
  });

  test("a note is restored beside one whose accent is written the other way", async () => {
    settings({});
    put(box.vault, "Caf\u00e9.md", "old");
    await mcp.call("delete_note", { path: "Caf\u00e9.md" });
    put(box.vault, "Cafe\u0301.md", "new");
    const back = await mcp.call("restore_from_trash", { id: "trash:Caf\u00e9.md" });
    assert.ok(!back.error, back.text);
    assert.equal(read(box.vault, "Cafe\u0301.md"), "new");
    assert.equal(read(box.vault, "Caf\u00e9 1.md"), "old");
  });

  test("delete_folder moves a folder to the trash instead of deleting it", async () => {
    put(box.vault, "Old/a.md", "a");
    put(box.vault, "Old/Deep/b.md", "b");
    const r = await mcp.call("delete_folder", { path: "Old" });
    assert.ok(!r.error, r.text);
    assert.ok(!fs.existsSync(path.join(box.vault, "Old")));
    assert.equal(read(box.vault, ".trash/Old/Deep/b.md"), "b");
    assert.match((await mcp.call("list_trash")).text, /Was: Old \(folder\)/);
    const back = await mcp.call("restore_from_trash", { id: "trash:Old" });
    assert.ok(!back.error, back.text);
    assert.equal(read(box.vault, "Old/Deep/b.md"), "b");
    assert.ok((await mcp.call("delete_note", { path: "Old" })).error);
    assert.ok((await mcp.call("delete_folder", { path: "Old/a.md" })).error);
  });

  test("items the old server trashed are listed and can be restored", async () => {
    put(box.vault, ".noteriv/trash/1700000000000-abc123.md", "old trash");
    put(box.vault, ".noteriv/trash/1700000000000-abc123.meta.json", JSON.stringify({ originalPath: "Archive/Gone.md", fileName: "Gone.md", deletedAt: "2026-11-01T10:00:00.000Z" }));
    const list = (await mcp.call("list_trash")).text;
    assert.match(list, /Was: Archive\/Gone\.md/);
    const id = list.split("\n").find((line, i, all) => all[i + 1]?.includes("Archive/Gone.md"));
    assert.match(id, /^old:/);
    const back = await mcp.call("restore_from_trash", { id });
    assert.ok(!back.error, back.text);
    assert.equal(read(box.vault, "Archive/Gone.md"), "old trash");
  });

  test("daily notes follow the folder and template settings, a template per weekday too", async () => {
    settings({ dailyNoteFolder: "Journal", dailyNoteTemplate: "Templates/{{dddd}}", dateProperties: true });
    put(box.vault, "Templates/Monday.md", "Monday plan for {{date}}\n");
    const r = await mcp.call("create_daily_note", { date: "2026-12-21" });
    assert.ok(!r.error, r.text);
    const text = read(box.vault, "Journal/2026-12-21.md");
    assert.match(text, /Monday plan for 2026-12-21/);
    assert.match(text, /^---\ncreated: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}\nmodified: /);
    // Tuesday has no template of its own: the note says so and is made anyway.
    const tue = await mcp.call("create_daily_note", { date: "2026-12-22", content: "Notes" });
    assert.match(tue.text, /template "Templates\/Tuesday" was not found/);
    assert.match(read(box.vault, "Journal/2026-12-22.md"), /Notes$/);
    // A note that is there is given back as it is.
    assert.match((await mcp.call("create_daily_note", { date: "2026-12-21" })).text, /^Exists: Journal\/2026-12-21\.md/);
    assert.equal((await mcp.call("get_recent_daily_notes", { count: 1 })).text, "Journal/2026-12-22.md");
    assert.ok((await mcp.call("create_daily_note", { date: "21/12/2026" })).error);
  });

  test("without a settings file the app's defaults apply", async () => {
    fs.rmSync(box.settingsFile, { force: true });
    const r = await mcp.call("create_daily_note", { date: "2026-12-23" });
    assert.ok(!r.error, r.text);
    assert.equal(read(box.vault, "Daily/2026-12-23.md"), "# 2026-12-23\n\n");
  });

  test("unique notes use the name format, folder and template settings", async () => {
    settings({ uniqueNoteFolder: "Zettel", uniqueNoteFormat: "YYYY-MM-DD", uniqueNoteTemplate: "Templates/Zettel" });
    put(box.vault, "Templates/Zettel.md", "# {{title}}\n");
    const first = await mcp.call("create_unique_note", { content: "An idea" });
    const second = await mcp.call("create_unique_note");
    const name1 = first.text.match(/Zettel\/(.+)\.md/)[1];
    const name2 = second.text.match(/Zettel\/(.+)\.md/)[1];
    assert.match(name1, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(name2, `${name1}-2`);
    assert.equal(read(box.vault, `Zettel/${name1}.md`), `# ${name1}\nAn idea`);
  });

  test("each vault has its own folder and template for unique notes", async () => {
    const other = path.join(box.root, "Other");
    fs.mkdirSync(other, { recursive: true });
    const config = path.join(box.config, "Noteriv", "config.json");
    fs.writeFileSync(config, JSON.stringify({ vaults: [{ id: "one", name: "One", path: box.vault }, { id: "two", name: "Two", path: other }], activeVaultId: "one" }));
    settings({
      uniqueNoteFolder: "Shared", uniqueNoteFormat: "[U]YYYY",
      vaultUniqueNotes: { one: { uniqueNoteFolder: "Ideas", uniqueNoteTemplate: "Templates/One" } },
    });
    put(box.vault, "Templates/One.md", "one: {{title}}\n");
    const second = await connect(box, [other]);
    try {
      const mine = await mcp.call("create_unique_note");
      assert.match(mine.text, /Ideas\/U\d{4}\.md/);
      assert.match(read(box.vault, mine.text.match(/Ideas\/U\d{4}\.md/)[0]), /^one: U\d{4}/);
      // A vault with none of its own uses the ones every vault had.
      assert.match((await second.call("create_unique_note")).text, /Shared\/U\d{4}\.md/);
    } finally {
      await second.client.close();
      fs.rmSync(config);
    }
  });

  test("create_note goes where new notes go and does not overwrite", async () => {
    settings({ newNoteLocation: "folder", newNoteFolder: "Inbox" });
    put(box.vault, "Templates/Meeting.md", "# {{title}} on {{date}}\n");
    put(box.vault, "Templates/Later.md", "{{date+1}} {{date+1y:YYYY}} {{date+1x}}");
    const r = await mcp.call("create_note", { name: "Standup", template: "Templates/Meeting", content: "- Agenda" });
    assert.ok(!r.error, r.text);
    assert.match(read(box.vault, "Inbox/Standup.md"), /^# Standup on \d{4}-\d{2}-\d{2}\n- Agenda$/);
    assert.ok(!(await mcp.call("create_note", { name: "Later", template: "Templates/Later" })).error);
    const later = new Date();
    later.setFullYear(later.getFullYear() + 1);
    assert.match(read(box.vault, "Inbox/Later.md"), new RegExp(`^\\d{4}-\\d{2}-\\d{2} ${later.getFullYear()} \\{\\{date\\+1x\\}\\}$`));
    assert.ok((await mcp.call("create_note", { name: "Standup" })).error);
    assert.ok(!(await mcp.call("create_note", { name: "Elsewhere", folder: "Projects" })).error);
    assert.ok(fs.existsSync(path.join(box.vault, "Projects/Elsewhere.md")));
    assert.ok((await mcp.call("create_note", { name: "a/b" })).error);
    assert.ok((await mcp.call("create_note", { name: "Out", folder: "../" })).error);
    // "The current note's folder" is the vault's top folder: the server has no open note.
    settings({ newNoteLocation: "current", newNoteFolder: "Inbox" });
    assert.ok(!(await mcp.call("create_note", { name: "AtTop" })).error);
    assert.ok(fs.existsSync(path.join(box.vault, "AtTop.md")));
  });

  test("write_note and append_to_note stamp created and modified when the app does", async () => {
    settings({ dateProperties: true });
    await mcp.call("write_note", { path: "Stamped.md", content: "# Stamped\n" });
    assert.match(read(box.vault, "Stamped.md"), /^---\ncreated: .+\nmodified: .+\n---\n# Stamped\n$/);
    put(box.vault, "Plain.md", "# Plain\n");
    await mcp.call("write_note", { path: "Plain.md", content: "# Plain\n" });
    assert.equal(read(box.vault, "Plain.md"), "# Plain\n", "the same text is not stamped");
    await mcp.call("append_to_note", { path: "Plain.md", content: "more" });
    assert.match(read(box.vault, "Plain.md"), /^---\nmodified: .+\n---\n# Plain\nmore$/);
    // The name picked in the app; a note that says modified keeps that name.
    settings({ dateProperties: true, modifiedProperty: "updated" });
    await mcp.call("write_note", { path: "Named.md", content: "# Named\n" });
    assert.match(read(box.vault, "Named.md"), /^---\ncreated: .+\nupdated: .+\n---\n# Named\n$/);
    put(box.vault, "Older.md", "---\nmodified: 2026-01-02T03:04\n---\n# Older\n");
    await mcp.call("append_to_note", { path: "Older.md", content: "more" });
    assert.match(read(box.vault, "Older.md"), /^---\nmodified: (?!2026-01-02).+\n---\n# Older\nmore$/);
    settings({});
    put(box.vault, "Off.md", "a");
    await mcp.call("append_to_note", { path: "Off.md", content: "b" });
    assert.equal(read(box.vault, "Off.md"), "a\nb");
  });

  test("a note with Windows line endings keeps them", async () => {
    settings({});
    put(box.vault, "Win.md", "# Win\r\n\r\nline\r\n");
    await mcp.call("append_to_note", { path: "Win.md", content: "added\nand more" });
    assert.equal(read(box.vault, "Win.md"), "# Win\r\n\r\nline\r\nadded\r\nand more");
    await mcp.call("set_property", { path: "Win.md", key: "status", value: "done" });
    assert.ok(read(box.vault, "Win.md").startsWith("---\r\nstatus: done\r\n---\r\n# Win\r\n"));
  });

  test("properties: get, set any JSON value, delete, and invalid YAML is left alone", async () => {
    settings({});
    put(box.vault, "Props.md", "---\ntitle: Old\n---\n# Body\n");
    await mcp.call("set_property", { path: "Props.md", key: "tags", value: ["a", "b"] });
    await mcp.call("set_property", { path: "Props.md", key: "count", value: 3 });
    await mcp.call("set_property", { path: "Props.md", key: "done", value: false });
    await mcp.call("set_property", { path: "Props.md", key: "title", value: "New" });
    const got = JSON.parse((await mcp.call("get_properties", { path: "Props.md" })).text);
    assert.deepEqual(got, { title: "New", tags: ["a", "b"], count: 3, done: false });
    await mcp.call("delete_property", { path: "Props.md", key: "count" });
    assert.ok(!("count" in JSON.parse((await mcp.call("get_properties", { path: "Props.md" })).text)));
    assert.match(read(box.vault, "Props.md"), /# Body\n$/);

    const broken = "---\ntitle: [unclosed\n---\nbody\n";
    put(box.vault, "Broken.md", broken);
    assert.ok((await mcp.call("set_property", { path: "Broken.md", key: "x", value: 1 })).error);
    assert.ok((await mcp.call("get_properties", { path: "Broken.md" })).error);
    assert.equal(read(box.vault, "Broken.md"), broken);
  });

  test("bookmarks are kept as the app keeps them", async () => {
    settings({});
    put(box.vault, "Book/Note.md", "# Note\n\n## Part\n");
    assert.ok(!(await mcp.call("add_bookmark", { path: "Book/Note.md" })).error);
    await mcp.call("add_bookmark", { path: "Book" });
    await mcp.call("add_bookmark", { path: "Book/Note.md", heading: "Part" });
    await mcp.call("add_bookmark", { query: "tag:#work" });
    await mcp.call("add_bookmark", { path: "Book/Note.md" }); // already there
    const stored = JSON.parse(read(box.vault, ".noteriv/bookmarks.json"));
    assert.deepEqual(stored.items, [
      { kind: "file", target: "Book/Note.md" },
      { kind: "folder", target: "Book" },
      { kind: "heading", target: "Book/Note.md#Part" },
      { kind: "search", target: "tag:#work" },
    ]);
    assert.equal((await mcp.call("list_bookmarks")).text, "file: Book/Note.md\nfolder: Book\nheading: Book/Note.md#Part\nsearch: tag:#work");
    await mcp.call("remove_bookmark", { query: "tag:#work" });
    assert.equal(JSON.parse(read(box.vault, ".noteriv/bookmarks.json")).items.length, 3);
    assert.ok((await mcp.call("add_bookmark", { path: "Missing.md" })).error);
  });

  test("with bookmarks kept in the notes, favorite goes into the note", async () => {
    settings({ bookmarksInNotes: true });
    put(box.vault, "Fav.md", "# Fav\n");
    put(box.vault, "Starred.md", "---\nfavorite: true\n---\n# Starred\n");
    await mcp.call("add_bookmark", { path: "Fav.md" });
    assert.match(read(box.vault, "Fav.md"), /^---\nfavorite: true\n---\n/);
    const list = (await mcp.call("list_bookmarks")).text;
    assert.match(list, /file: Fav\.md/);
    assert.match(list, /file: Starred\.md/, "a note marked in its properties is listed");
    await mcp.call("remove_bookmark", { path: "Starred.md" });
    assert.match(read(box.vault, "Starred.md"), /favorite: false/);
    assert.doesNotMatch((await mcp.call("list_bookmarks")).text, /Starred/);
  });

  test("rename_note does not overwrite, moves bookmarks, and names the notes that link to the old path", async () => {
    settings({});
    put(box.vault, "Ren/From.md", "# From\n");
    put(box.vault, "Ren/Taken.md", "keep me");
    put(box.vault, "Ren/Linker.md", "See [[From]] and [this](From.md).\n");
    await mcp.call("add_bookmark", { path: "Ren/From.md" });
    assert.ok((await mcp.call("rename_note", { old_path: "Ren/From.md", new_path: "Ren/Taken.md" })).error);
    assert.equal(read(box.vault, "Ren/Taken.md"), "keep me");
    const r = await mcp.call("rename_note", { old_path: "Ren/From.md", new_path: "Ren/To.md" });
    assert.ok(!r.error, r.text);
    assert.match(r.text, /Ren\/Linker\.md \(line 1\)/);
    assert.ok(JSON.parse(read(box.vault, ".noteriv/bookmarks.json")).items.some((b) => b.target === "Ren/To.md"));
    assert.equal(read(box.vault, "Ren/Linker.md"), "See [[From]] and [this](From.md).\n");
    // Deleting a note drops its bookmark.
    await mcp.call("delete_note", { path: "Ren/To.md" });
    assert.ok(!JSON.parse(read(box.vault, ".noteriv/bookmarks.json")).items.some((b) => b.target === "Ren/To.md"));
  });

  test("backlinks and outgoing links are resolved the way the app resolves them", async () => {
    settings({ excludedFiles: "Excluded/" });
    put(box.vault, "Links/Target.md", "# Target\n");
    put(box.vault, "Links/Wiki.md", "x\n[[Target]]\n");
    put(box.vault, "Links/Alias.md", "[[Target|the target]]\n");
    put(box.vault, "Links/Heading.md", "[[Target#Part]]\n");
    put(box.vault, "Links/Embed.md", "![[Target]]\n");
    put(box.vault, "Links/Md.md", "[go](./Target.md)\n");
    put(box.vault, "Other/MdFromTop.md", "[go](Links/Target.md)\n");
    put(box.vault, "Links/Code.md", "`[[Target]]`\n```\n[[Target]]\n```\n");
    put(box.vault, "Excluded/Hidden.md", "[[Target]]\n");
    const found = (await mcp.call("get_backlinks", { path: "Links/Target.md" })).text.split("\n").sort();
    assert.deepEqual(found, [
      "Links/Alias.md (line 1)",
      "Links/Embed.md (line 1)",
      "Links/Heading.md (line 1)",
      "Links/Md.md (line 1)",
      "Links/Wiki.md (line 2)",
      "Other/MdFromTop.md (line 1)",
    ]);
    put(box.vault, "Links/Out.md", "[[Target]] [[Nowhere]] [a](Target.md) [web](https://example.com)\n");
    const out = (await mcp.call("get_outgoing_links", { path: "Links/Out.md" })).text;
    assert.match(out, /Target → Links\/Target\.md/);
    assert.match(out, /Nowhere \(no such file yet\)/);
    assert.doesNotMatch(out, /example\.com/);
  });

  test("tags leave out headings, code and links, as the app's Tags pane does", async () => {
    put(box.vault, "Tags/T.md", "# Heading\n#real and #nested/tag\n`#code`\n```\n#fenced\n```\nhttps://x.com/#anchor\n");
    const tags = (await mcp.call("get_tags")).text;
    assert.match(tags, /#real \(1\)/);
    assert.match(tags, /#nested\/tag \(1\)/);
    assert.doesNotMatch(tags, /#code|#fenced|#anchor|#Heading/);
  });

  test("list_tasks lists open tasks, ticked ones on request, and skips code", async () => {
    settings({});
    put(box.vault, "Tasks/List.md", "- [ ] Open one\n  - [x] Done sub\n* [ ] Star\n1. [ ] Numbered\n```\n- [ ] in code\n```\n");
    const open = (await mcp.call("list_tasks", { path: "Tasks" })).text.split("\n");
    assert.deepEqual(open, ["Tasks/List.md:1 [ ] Open one", "Tasks/List.md:3 [ ] Star", "Tasks/List.md:4 [ ] Numbered"]);
    const all = (await mcp.call("list_tasks", { path: "Tasks/List.md", include_done: true })).text;
    assert.match(all, /Tasks\/List\.md:2 {3}\[x\] Done sub/);
  });

  test("search leaves out excluded files", async () => {
    settings({ excludedFiles: "Secret/" });
    put(box.vault, "Secret/S.md", "needle");
    put(box.vault, "Open/O.md", "needle");
    const r = (await mcp.call("search_notes", { query: "needle" })).text;
    assert.match(r, /Open\/O\.md/);
    assert.doesNotMatch(r, /Secret/);
  });

  test("get_note_info reads properties with the app's parser", async () => {
    put(box.vault, "Info.md", "---\r\ntags:\r\n  - one\r\n  - two\r\nrating: 4\r\n---\r\n# Info #tag\r\n[[Target]]\r\n");
    const info = (await mcp.call("get_note_info", { path: "Info.md" })).text;
    assert.match(info, /tags: \["one","two"\]/);
    assert.match(info, /rating: 4/);
    assert.match(info, /Links: Target/);
  });
});

describe("noteriv-mcp with the app's config", () => {
  test("finds the active vault in config.json, with no path given", async () => {
    const box = scratch();
    put(box.vault, "Hello.md", "from the config's vault");
    fs.writeFileSync(path.join(box.config, "Noteriv", "config.json"), JSON.stringify({ vaults: [{ id: "v1", name: "Vault", path: box.vault }], activeVaultId: "v1" }));
    const mcp = await connect(box, []);
    try {
      assert.equal((await mcp.call("read_note", { path: "Hello.md" })).text, "from the config's vault");
      assert.match((await mcp.call("list_vaults")).text, /\[ACTIVE\]/);
    } finally {
      await mcp.client.close();
      fs.rmSync(box.root, { recursive: true, force: true });
    }
  });
});
