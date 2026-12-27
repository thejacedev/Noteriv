/**
 * Noteriv MCP Server
 *
 * Lets an AI assistant read, write, search and organize the notes in a
 * Noteriv vault. It does what the desktop app does with the same files: the
 * same trash, daily and unique notes, properties, bookmarks, tags and links.
 * Most of that is the app's own code (desktop/src/lib), bundled in by
 * build.mjs, so the two cannot drift apart.
 *
 * Usage:
 *   noteriv-mcp                    # the active vault from the Noteriv app's config
 *   noteriv-mcp /path/to/vault     # a vault of your choosing
 *
 * Edit this file, not index.js: index.js is built from it (npm run build).
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import fs from "fs";
import path from "path";
import os from "os";

import { installNodeApi } from "./node-api.js";

// The app's own code. Paths are relative so the bundle needs no aliases.
import { mergeSettings } from "../../desktop/src/lib/settings";
import { vaultUniqueNotesFrom } from "../../desktop/src/lib/vault-unique-notes";
import { readProperties, setProperty, deleteProperty, hasInvalidProperties } from "../../desktop/src/lib/properties";
import {
  parseBookmarks,
  serializeBookmarks,
  hasBookmark,
  renameBookmarkPaths,
  removeBookmarkPaths,
} from "../../desktop/src/lib/bookmarks";
import {
  FAVORITE_PROPERTY,
  favoriteKey,
  canHoldFavorite,
  favoriteValue,
  bookmarksWithFavorites,
} from "../../desktop/src/lib/bookmarks-in-notes";
import { dailyNoteFolder, dailyNoteText, dailyTemplateName } from "../../desktop/src/lib/daily-note";
import { dateStampOf, takesDateProperties, withCreatedProperties, withModifiedProperty } from "../../desktop/src/lib/date-properties";
import { isBoardContent } from "../../desktop/src/lib/board-utils";
import { parseTags } from "../../desktop/src/lib/tag-utils";
import { trashFile, listTrash, restoreFile, freeName } from "../../desktop/src/lib/trash-utils";
import {
  newNoteFolder,
  uniqueNoteFolder,
  templatePath,
  nextUniqueName,
  parseExcludedPatterns,
  isExcludedPath,
} from "../../desktop/src/lib/file-list";
import { fillTemplate } from "../../desktop/src/lib/template-utils";
import { sameText, withLineEndingsOf } from "../../desktop/src/lib/line-endings";
import { LinkIndex, isNotePath } from "../../desktop/src/lib/link-resolve";
import { outgoingLinks } from "../../desktop/src/lib/mentions";
import { nameKey } from "../../desktop/src/lib/name-key";

installNodeApi();

const VERSION = "1.1.0";

// --- The app's config and settings ---

function findConfigDir() {
  const platform = os.platform();
  if (platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "Noteriv");
  if (platform === "win32") return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Noteriv");
  // Linux: prefer the Tauri config dir (~/.config/Noteriv). Fall back to the
  // legacy Electron lowercase dir only if the Tauri one has no config.json,
  // so users mid-migration keep working.
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  const tauri = path.join(base, "Noteriv");
  if (fs.existsSync(path.join(tauri, "config.json"))) return tauri;
  const legacy = path.join(base, "noteriv");
  if (fs.existsSync(path.join(legacy, "config.json"))) return legacy;
  return tauri;
}

function loadNoterivConfig() {
  const configPath = path.join(findConfigDir(), "config.json");
  try {
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      return { vaults: Array.isArray(config.vaults) ? config.vaults : [], activeVaultId: config.activeVaultId ?? null };
    }
  } catch {}
  return { vaults: [], activeVaultId: null };
}

/**
 * The app's settings (Settings > General and the rest), read fresh for each
 * call so a change made in the app counts at once. Only read, never written.
 * Without a settings file (a container, a vault the app never opened) the
 * app's defaults apply.
 */
function appSettings() {
  return mergeSettings(storedSettings());
}

/** What the settings file holds, or nothing without one. */
function storedSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(findConfigDir(), "settings.json"), "utf-8"));
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

/** The folder and template for unique notes: each vault has its own. */
function uniqueNotesOf(vaultPath) {
  const vault = loadNoterivConfig().vaults.find((v) => path.resolve(String(v.path)) === path.resolve(vaultPath));
  return vaultUniqueNotesFrom(storedSettings(), vault?.id);
}

// --- Vault resolution ---

let activeVaultPath = process.argv[2] || null;

function getActiveVault() {
  if (activeVaultPath) return activeVaultPath;
  const config = loadNoterivConfig();
  if (config.activeVaultId) {
    const vault = config.vaults.find((v) => v.id === config.activeVaultId);
    if (vault) return vault.path;
  }
  if (config.vaults.length > 0) return config.vaults[0].path;
  return null;
}

function requireVault() {
  const vp = getActiveVault();
  if (!vp || !fs.existsSync(vp)) throw new Error("No active vault. Use switch_vault or set_vault_path first.");
  return path.resolve(vp);
}

/** Folders of the app's own that a tool never reads or writes by path. */
const APP_FOLDERS = new Set([".noteriv", ".trash", ".git"]);

/**
 * A path a tool was given, made full. It has to stay inside the vault and
 * out of the app's own folders: "../x", "/etc/x" and ".git/config" are
 * refused.
 */
function inVault(vp, given, { allowRoot = false } = {}) {
  if (typeof given !== "string" || given.trim() === "") {
    if (allowRoot) return vp;
    throw new Error("A path inside the vault is needed.");
  }
  const full = path.resolve(vp, given.trim());
  if (full === vp) {
    if (allowRoot) return vp;
    throw new Error("That is the vault itself; give a path inside it.");
  }
  if (!full.startsWith(vp + path.sep)) throw new Error(`Not inside the vault: ${given}`);
  // Folder names ignore case on Windows and macOS: .GIT is .git there.
  const first = path.relative(vp, full).split(path.sep)[0];
  if (APP_FOLDERS.has(first.toLowerCase())) throw new Error(`${first} is the app's own folder: ${given}`);
  return full;
}

/** A full path as a path inside the vault, with "/" between folders. */
function rel(vp, full) {
  return path.relative(vp, full).split(path.sep).join("/");
}

const isNoteFile = (name) => /\.(md|markdown)$/i.test(name);

// --- File helpers ---

/**
 * Everything in a folder, depth first, in the order the app lists files
 * (`list_markdown_files` in the app): names that start with a dot,
 * node_modules and links are left out.
 */
function walkDir(dir, base = "") {
  const results = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return results; }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.isSymbolicLink()) continue;
    const fullPath = path.join(dir, entry.name);
    const relPath = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push({ type: "folder", path: relPath, fullPath });
      results.push(...walkDir(fullPath, relPath));
    } else {
      results.push({ type: "file", path: relPath, fullPath, name: entry.name });
    }
  }
  return results;
}

function listNotes(vp, folder) {
  const base = folder ? inVault(vp, folder) : vp;
  return walkDir(base, folder ? rel(vp, base) : "").filter((f) => f.type === "file" && isNoteFile(f.name));
}

function readText(full) {
  try { return fs.readFileSync(full, "utf-8"); } catch { return null; }
}

function writeText(full, content) {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf-8");
}

/** The excluded-files patterns from Settings > General. */
function excludedTest(settings) {
  const patterns = parseExcludedPatterns(settings.excludedFiles);
  return (relPath) => patterns.length > 0 && isExcludedPath(relPath, patterns);
}

/**
 * A new note's text with `created` and `updated` (or `modified`, where that
 * is the name picked), when "Fill in created and updated" is on: what the app
 * does for a note it makes.
 */
function newNoteText(settings, full, text) {
  const stamp = dateStampOf(settings);
  return stamp && takesDateProperties(full) && !isBoardContent(text)
    ? withCreatedProperties(text, new Date(), stamp)
    : text;
}

/**
 * The text that goes over a note that holds `before`: its `updated` or
 * `modified` set when that setting is on and the text really changed, and the note's own
 * line endings kept (a note with Windows line endings keeps them).
 */
function savedText(settings, full, next, before) {
  let text = next;
  const stamp = dateStampOf(settings);
  if (stamp && takesDateProperties(full) && !isBoardContent(text) && !sameText(text, before)) {
    text = withModifiedProperty(text, new Date(), stamp);
  }
  return withLineEndingsOf(text, before);
}

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// --- Bookmarks (.noteriv/bookmarks.json, as the app keeps them) ---

function bookmarksFile(vp) {
  return path.join(vp, ".noteriv", "bookmarks.json");
}

function loadBookmarks(vp) {
  return parseBookmarks(readText(bookmarksFile(vp)), vp);
}

function saveBookmarks(vp, store) {
  writeText(bookmarksFile(vp), serializeBookmarks(store, vp));
}

/** Every note's `favorite` property, for "Keep note bookmarks in the notes". */
function noteFavorites(vp) {
  const favorites = new Map();
  for (const note of listNotes(vp)) {
    if (!canHoldFavorite(note.fullPath)) continue;
    const content = readText(note.fullPath);
    if (!content || hasInvalidProperties(content)) continue;
    const property = readProperties(content).find((p) => p.key === FAVORITE_PROPERTY);
    const favorite = property ? favoriteValue(property.value) : undefined;
    if (favorite !== undefined) favorites.set(favoriteKey(note.fullPath), { path: note.fullPath, favorite });
  }
  return favorites;
}

/** Set a note's `favorite` property, unless it already says that. Returns a problem, or null. */
function setFavorite(full, favorite) {
  const content = readText(full);
  if (content === null) return "the note could not be read";
  if (hasInvalidProperties(content)) return "its properties could not be read, so `favorite` was not written";
  const current = readProperties(content).find((p) => p.key === FAVORITE_PROPERTY);
  if (current && favoriteValue(current.value) === favorite) return null;
  writeText(full, withLineEndingsOf(setProperty(content, FAVORITE_PROPERTY, favorite), content));
  return null;
}

function bookmarkLine(vp, bookmark) {
  const where = bookmark.group ? ` [${bookmark.group}]` : "";
  if (bookmark.kind === "search") return `search: ${bookmark.target}${where}`;
  const hash = bookmark.kind === "heading" ? bookmark.target.indexOf("#") : -1;
  const target = hash >= 0 ? bookmark.target.slice(0, hash) : bookmark.target;
  const rest = hash >= 0 ? bookmark.target.slice(hash) : "";
  const shown = target.startsWith(vp + path.sep) ? rel(vp, target) : target;
  return `${bookmark.kind}: ${shown}${rest}${where}`;
}

// --- Links, the way the app resolves them ---

function linkIndex(vp) {
  const files = walkDir(vp).filter((f) => f.type === "file");
  return new LinkIndex([
    ...files.filter((f) => isNotePath(f.path)).map((f) => f.path),
    ...files.filter((f) => !isNotePath(f.path)).map((f) => f.path),
  ]);
}

/** The notes and files a note links to, resolved: [{ written, file, line }]. */
function resolvedLinks(index, fromRel, content) {
  return outgoingLinks(content).map((link) => ({
    written: link.target,
    file: link.markdown ? index.markdown(fromRel, link.target) : index.wiki(fromRel, link.target),
    line: link.line,
  }));
}

/** The notes with a link to `targetRel`: [{ path, line }]. */
function backlinksTo(vp, index, targetRel, skip = () => false) {
  const found = [];
  for (const note of listNotes(vp)) {
    if (note.path === targetRel || skip(note.path)) continue;
    const content = readText(note.fullPath);
    if (!content) continue;
    const hit = resolvedLinks(index, note.path, content).find((link) => link.file === targetRel);
    if (hit) found.push({ path: note.path, line: hit.line });
  }
  return found;
}

// --- Tasks ---

const TASK_LINE = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/;
const FENCE = /^\s*(`{3,}|~{3,})/;

function tasksIn(content) {
  const tasks = [];
  let fence = null;
  content.split(/\r?\n/).forEach((line, i) => {
    const f = line.match(FENCE);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      return;
    }
    if (fence !== null) return;
    const m = line.match(TASK_LINE);
    if (m) tasks.push({ line: i + 1, done: m[2] !== " ", text: m[3].trim(), depth: m[1].replace(/\t/g, "    ").length });
  });
  return tasks;
}

// --- MCP Server ---

const server = new Server(
  { name: "noteriv", version: VERSION },
  { capabilities: { tools: {}, resources: {} } }
);

const PATH = { type: "string", description: "Path inside the vault (e.g. 'Projects/todo.md')" };

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    // --- Vault management ---
    { name: "list_vaults", description: "List all Noteriv vaults with their names, paths, and IDs", inputSchema: { type: "object", properties: {} } },
    { name: "get_active_vault", description: "Get the currently active vault name and path", inputSchema: { type: "object", properties: {} } },
    { name: "switch_vault", description: "Switch to a different vault by name or ID (for this server only; the app keeps its own)", inputSchema: { type: "object", properties: { name_or_id: { type: "string", description: "Vault name or ID" } }, required: ["name_or_id"] } },
    { name: "set_vault_path", description: "Set a custom vault path (for vaults not in Noteriv config)", inputSchema: { type: "object", properties: { path: { type: "string", description: "Absolute path to vault directory" } }, required: ["path"] } },

    // --- Notes ---
    { name: "read_note", description: "Read a note's full content by relative path", inputSchema: { type: "object", properties: { path: PATH }, required: ["path"] } },
    { name: "write_note", description: "Create or overwrite a note. A note with Windows line endings keeps them. With the app's 'Fill in created and updated' setting on, a new note gets created and updated properties and a changed one gets a new updated (or modified, where that is the name picked in the app or already in the note).", inputSchema: { type: "object", properties: { path: PATH, content: { type: "string", description: "Full markdown content" } }, required: ["path", "content"] } },
    { name: "append_to_note", description: "Append text to the end of an existing note", inputSchema: { type: "object", properties: { path: PATH, content: { type: "string", description: "Text to append" } }, required: ["path", "content"] } },
    { name: "create_note", description: "Make a new note named `name`, where the app's 'New notes go' setting puts new notes (or in `folder`). Refuses a name that is taken. Optionally starts from a template note.", inputSchema: { type: "object", properties: { name: { type: "string", description: "Note name, without .md" }, content: { type: "string", description: "Optional text (after the template's, if one is given)" }, folder: { type: "string", description: "Optional folder inside the vault" }, template: { type: "string", description: "Optional template note, e.g. 'Templates/Meeting'. {{date}}, {{time}}, {{datetime}}, {{title}}, {{weekday}}, {{month}}, {{year}} are filled in." } }, required: ["name"] } },
    { name: "create_unique_note", description: "Make a unique note named from the time (Zettelkasten style), with the app's unique note settings: name format, folder and template", inputSchema: { type: "object", properties: { content: { type: "string", description: "Optional text (after the template's, if one is set)" } } } },
    { name: "delete_note", description: "Move a note or file to Noteriv's trash (the vault's .trash folder), where it can be restored with restore_from_trash or from the app's Trash. Its bookmarks go too.", inputSchema: { type: "object", properties: { path: PATH }, required: ["path"] } },
    { name: "rename_note", description: "Rename or move a note or file. Refuses to overwrite one that is there. Bookmarks follow it. Links to it in other notes are NOT rewritten (the app's own rename does that); the result lists the notes that still link to the old path.", inputSchema: { type: "object", properties: { old_path: PATH, new_path: PATH }, required: ["old_path", "new_path"] } },

    // --- Browsing ---
    { name: "list_notes", description: "List all markdown notes in the vault (or a subfolder)", inputSchema: { type: "object", properties: { folder: { type: "string", description: "Optional subfolder" } } } },
    { name: "list_folders", description: "List all folders in the vault", inputSchema: { type: "object", properties: {} } },
    { name: "list_all_files", description: "List ALL files (not just markdown) in the vault", inputSchema: { type: "object", properties: { folder: { type: "string", description: "Optional subfolder" } } } },
    { name: "search_notes", description: "Full-text search across notes, returns files and matching lines. Files matched by the app's 'Excluded files' setting are left out, as in the app's search.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },

    // --- Folders ---
    { name: "create_folder", description: "Create a new folder in the vault", inputSchema: { type: "object", properties: { path: { type: "string", description: "Relative folder path" } }, required: ["path"] } },
    { name: "delete_folder", description: "Move a folder, with everything in it, to Noteriv's trash, where it can be restored", inputSchema: { type: "object", properties: { path: { type: "string", description: "Relative folder path" } }, required: ["path"] } },

    // --- Trash ---
    { name: "list_trash", description: "List what is in Noteriv's trash: an id for each item, where it was, and when it was deleted", inputSchema: { type: "object", properties: {} } },
    { name: "restore_from_trash", description: "Put an item from the trash back where it was. A file there now is kept and the restored one gets a number.", inputSchema: { type: "object", properties: { id: { type: "string", description: "The id from list_trash" } }, required: ["id"] } },

    // --- Properties ---
    { name: "get_properties", description: "Read a note's properties (its YAML frontmatter) as JSON", inputSchema: { type: "object", properties: { path: PATH }, required: ["path"] } },
    { name: "set_property", description: "Set one property of a note. The value can be text, a number, true/false, a list, or null. Other properties and the note's text are left as they are.", inputSchema: { type: "object", properties: { path: PATH, key: { type: "string" }, value: { description: "Any JSON value" } }, required: ["path", "key", "value"] } },
    { name: "delete_property", description: "Remove one property from a note", inputSchema: { type: "object", properties: { path: PATH, key: { type: "string" } }, required: ["path", "key"] } },

    // --- Bookmarks ---
    { name: "list_bookmarks", description: "List the vault's bookmarks, as the app's Bookmarks pane shows them", inputSchema: { type: "object", properties: {} } },
    { name: "add_bookmark", description: "Bookmark a note, file or folder (path), a heading in a note (path and heading), or a search (query). With the app's 'Keep note bookmarks in the notes' on, a bookmarked note also gets favorite: true.", inputSchema: { type: "object", properties: { path: PATH, heading: { type: "string", description: "Optional heading text in the note" }, query: { type: "string", description: "A search to bookmark, instead of a path" } } } },
    { name: "remove_bookmark", description: "Remove a bookmark (path, path and heading, or query). With 'Keep note bookmarks in the notes' on, the note's favorite becomes false.", inputSchema: { type: "object", properties: { path: PATH, heading: { type: "string" }, query: { type: "string" } } } },

    // --- Knowledge graph ---
    { name: "get_tags", description: "List all #tags and which notes use them (tags in code and headings are not tags)", inputSchema: { type: "object", properties: {} } },
    { name: "get_backlinks", description: "Find all notes that link to a given note: [[wiki links]], embeds and [markdown](links.md), resolved the way the app resolves them", inputSchema: { type: "object", properties: { path: PATH }, required: ["path"] } },
    { name: "get_outgoing_links", description: "List the links in a note and the file each one points at", inputSchema: { type: "object", properties: { path: PATH }, required: ["path"] } },
    { name: "list_tasks", description: "List the task checkboxes (- [ ] and - [x]) in the vault, a folder or one note, with where each is", inputSchema: { type: "object", properties: { path: { type: "string", description: "Optional note or folder" }, include_done: { type: "boolean", description: "Also list ticked tasks (default false)" } } } },

    // --- Stats & meta ---
    { name: "get_vault_stats", description: "Get vault statistics (note count, words, characters)", inputSchema: { type: "object", properties: {} } },
    { name: "get_note_info", description: "Get metadata about a note (properties, word count, tags, links)", inputSchema: { type: "object", properties: { path: PATH }, required: ["path"] } },

    // --- Daily notes ---
    { name: "create_daily_note", description: "Create or get a daily note (today, or `date`), in the app's daily notes folder and from its daily template (which may name a template per weekday)", inputSchema: { type: "object", properties: { date: { type: "string", description: "Optional YYYY-MM-DD (default today)" }, content: { type: "string", description: "Optional text. Without a daily template it is the whole note; with one it comes after the template's text." } } } },
    { name: "get_recent_daily_notes", description: "List the last N daily notes", inputSchema: { type: "object", properties: { count: { type: "number", description: "How many (default 7)" } } } },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name } = request.params;
  const args = request.params.arguments || {};

  try {
    switch (name) {
      // --- Vault management ---
      case "list_vaults": {
        const config = loadNoterivConfig();
        const text = config.vaults.map((v) => `${v.name} (${v.id})\n  Path: ${v.path}${v.id === config.activeVaultId ? "\n  [ACTIVE]" : ""}`).join("\n\n");
        return ok(text || "No vaults configured");
      }
      case "get_active_vault": {
        const config = loadNoterivConfig();
        const vault = config.vaults.find((v) => v.id === config.activeVaultId);
        if (activeVaultPath) return ok(`Active vault (manual): ${activeVaultPath}`);
        if (vault) return ok(`${vault.name}\nPath: ${vault.path}\nID: ${vault.id}`);
        return ok("No active vault");
      }
      case "switch_vault": {
        const config = loadNoterivConfig();
        const wanted = String(args.name_or_id ?? "");
        const vault = config.vaults.find((v) => v.id === wanted || String(v.name).toLowerCase() === wanted.toLowerCase());
        if (!vault) return err(`Vault not found: ${wanted}\nAvailable: ${config.vaults.map((v) => v.name).join(", ")}`);
        activeVaultPath = vault.path;
        return ok(`Switched to: ${vault.name} (${vault.path})`);
      }
      case "set_vault_path": {
        if (typeof args.path !== "string" || !fs.existsSync(args.path)) return err(`Path does not exist: ${args.path}`);
        if (!fs.statSync(args.path).isDirectory()) return err(`Not a folder: ${args.path}`);
        activeVaultPath = args.path;
        return ok(`Vault path set to: ${args.path}`);
      }

      // --- Notes ---
      case "read_note": {
        const vp = requireVault();
        const content = readText(inVault(vp, args.path));
        if (content === null) return err(`Not found: ${args.path}`);
        return ok(content);
      }
      case "write_note": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        const content = String(args.content ?? "");
        const before = readText(full);
        const settings = appSettings();
        if (before === null) {
          writeText(full, newNoteText(settings, full, content));
          return ok(`Created: ${rel(vp, full)}`);
        }
        writeText(full, savedText(settings, full, content, before));
        return ok(`Written: ${rel(vp, full)}`);
      }
      case "append_to_note": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        const existing = readText(full);
        if (existing === null) return err(`Not found: ${args.path}`);
        const sep = existing === "" || existing.endsWith("\n") ? "" : "\n";
        writeText(full, savedText(appSettings(), full, existing + sep + String(args.content ?? ""), existing));
        return ok(`Appended to: ${rel(vp, full)}`);
      }
      case "create_note": {
        const vp = requireVault();
        const settings = appSettings();
        const title = String(args.name ?? "").trim().replace(/\.(md|markdown)$/i, "");
        if (!title || /[\\/]/.test(title)) return err("A name without slashes is needed; give the folder as `folder`.");
        const folder = typeof args.folder === "string" && args.folder.trim()
          ? inVault(vp, args.folder)
          : path.resolve(newNoteFolder(vp, settings.newNoteLocation, settings.newNoteFolder, null));
        const full = inVault(vp, path.join(folder, `${title}.md`));
        if (fs.existsSync(full)) return err(`There is a note there already: ${rel(vp, full)}`);
        let text = "";
        if (typeof args.template === "string" && args.template.trim()) {
          const from = inVault(vp, /\.(md|markdown)$/i.test(args.template.trim()) ? args.template.trim() : `${args.template.trim()}.md`);
          const template = readText(from);
          if (template === null) return err(`Template not found: ${rel(vp, from)}`);
          text = fillTemplate(template, title);
        }
        if (args.content) text = text ? `${text}${text.endsWith("\n") ? "" : "\n"}${args.content}` : String(args.content);
        writeText(full, newNoteText(settings, full, text));
        return ok(`Created: ${rel(vp, full)}`);
      }
      case "create_unique_note": {
        const vp = requireVault();
        const settings = appSettings();
        const own = uniqueNotesOf(vp);
        const folder = path.resolve(uniqueNoteFolder(vp, own.uniqueNoteFolder, settings.newNoteLocation, settings.newNoteFolder, null));
        inVault(vp, folder, { allowRoot: true });
        fs.mkdirSync(folder, { recursive: true });
        const taken = new Set(fs.readdirSync(folder).map(nameKey));
        const title = nextUniqueName(new Date(), settings.uniqueNoteFormat, (c) => taken.has(nameKey(`${c}.md`)));
        const full = path.join(folder, `${title}.md`);
        let text = "";
        let note = "";
        const from = templatePath(vp, own.uniqueNoteTemplate);
        if (from) {
          const template = readText(from);
          if (template === null) note = `\n(The unique note template was not found: ${rel(vp, from)})`;
          else text = fillTemplate(template, title);
        }
        if (args.content) text = text ? `${text}${text.endsWith("\n") ? "" : "\n"}${args.content}` : String(args.content);
        writeText(full, newNoteText(settings, full, text));
        return ok(`Created: ${rel(vp, full)}${note}`);
      }
      case "delete_note": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        if (!fs.existsSync(full)) return err(`Not found: ${args.path}`);
        if (fs.statSync(full).isDirectory()) return err(`That is a folder; use delete_folder: ${args.path}`);
        if (!(await trashFile(vp, full))) return err(`Could not move it to the trash: ${args.path}`);
        dropBookmarks(vp, full);
        return ok(`Moved to Noteriv's trash: ${rel(vp, full)}${systemTrashNote()}`);
      }
      case "rename_note": {
        const vp = requireVault();
        const oldFull = inVault(vp, args.old_path);
        const newFull = inVault(vp, args.new_path);
        if (!fs.existsSync(oldFull)) return err(`Not found: ${args.old_path}`);
        const sameFile = oldFull.toLowerCase() === newFull.toLowerCase();
        if (!sameFile && fs.existsSync(newFull)) return err(`There is a file there already: ${args.new_path}`);
        const index = linkIndex(vp);
        const linking = fs.statSync(oldFull).isDirectory() ? [] : backlinksTo(vp, index, rel(vp, oldFull));
        fs.mkdirSync(path.dirname(newFull), { recursive: true });
        fs.renameSync(oldFull, newFull);
        const store = loadBookmarks(vp);
        const moved = renameBookmarkPaths(store, oldFull, newFull);
        if (moved !== store) saveBookmarks(vp, moved);
        let text = `Renamed: ${rel(vp, oldFull)} → ${rel(vp, newFull)}`;
        if (linking.length > 0) {
          text += `\nLinks to it were not changed. These notes still link to the old path:\n${linking.map((l) => `  ${l.path} (line ${l.line})`).join("\n")}`;
        }
        return ok(text);
      }

      // --- Browsing ---
      case "list_notes": {
        const vp = requireVault();
        return ok(listNotes(vp, args.folder).map((n) => n.path).join("\n") || "No notes found");
      }
      case "list_folders": {
        const vp = requireVault();
        return ok(walkDir(vp).filter((f) => f.type === "folder").map((f) => f.path).join("\n") || "No folders");
      }
      case "list_all_files": {
        const vp = requireVault();
        const base = args.folder ? inVault(vp, args.folder) : vp;
        const all = walkDir(base, base === vp ? "" : rel(vp, base)).filter((f) => f.type === "file");
        return ok(all.map((f) => f.path).join("\n") || "No files");
      }
      case "search_notes": {
        const vp = requireVault();
        const query = String(args.query ?? "");
        if (!query) return err("A query is needed.");
        const q = query.toLowerCase();
        const excluded = excludedTest(appSettings());
        const results = [];
        for (const note of listNotes(vp)) {
          if (excluded(note.path)) continue;
          const content = readText(note.fullPath);
          if (content === null) continue;
          if (content.toLowerCase().includes(q) || note.name.toLowerCase().includes(q)) {
            const matches = [];
            content.split(/\r?\n/).forEach((line, i) => {
              if (line.toLowerCase().includes(q)) matches.push(`  L${i + 1}: ${line.trim()}`);
            });
            results.push(`${note.path}${matches.length ? "\n" + matches.slice(0, 5).join("\n") : ""}`);
          }
          if (results.length >= 20) break;
        }
        return ok(results.join("\n\n") || "No results");
      }

      // --- Folders ---
      case "create_folder": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        fs.mkdirSync(full, { recursive: true });
        return ok(`Created: ${rel(vp, full)}`);
      }
      case "delete_folder": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        if (!fs.existsSync(full)) return err(`Not found: ${args.path}`);
        if (!fs.statSync(full).isDirectory()) return err(`That is a file; use delete_note: ${args.path}`);
        if (!(await trashFile(vp, full))) return err(`Could not move it to the trash: ${args.path}`);
        dropBookmarks(vp, full);
        return ok(`Moved to Noteriv's trash, with everything in it: ${rel(vp, full)}${systemTrashNote()}`);
      }

      // --- Trash ---
      case "list_trash": {
        const vp = requireVault();
        const items = await listTrash(vp);
        if (items.length === 0) return ok("The trash is empty");
        return ok(items.map((item) => {
          const was = item.originalPath.startsWith(vp + path.sep) ? rel(vp, item.originalPath) : item.originalPath;
          return `${item.id}\n  Was: ${was}${item.isDirectory ? " (folder)" : ""}\n  Deleted: ${item.deletedAt || "unknown"}`;
        }).join("\n\n"));
      }
      case "restore_from_trash": {
        const vp = requireVault();
        const items = await listTrash(vp);
        const item = items.find((i) => i.id === args.id);
        if (!item) return err(`Not in the trash: ${args.id}`);
        const folder = path.dirname(item.originalPath);
        let there = new Set();
        try { there = new Set(fs.readdirSync(folder).filter((n) => !n.startsWith(".")).map(nameKey)); } catch {}
        const name = freeName(path.basename(item.originalPath), (c) => there.has(nameKey(c)), item.isDirectory);
        if (!(await restoreFile(vp, item.id))) return err(`Could not restore: ${args.id}`);
        const back = path.join(folder, name);
        return ok(`Restored: ${back.startsWith(vp + path.sep) ? rel(vp, back) : back}`);
      }

      // --- Properties ---
      case "get_properties": {
        const vp = requireVault();
        const content = readText(inVault(vp, args.path));
        if (content === null) return err(`Not found: ${args.path}`);
        if (hasInvalidProperties(content)) return err(`The properties of ${args.path} are not valid YAML, so they cannot be read.`);
        return ok(JSON.stringify(Object.fromEntries(readProperties(content).map((p) => [p.key, p.value])), null, 2));
      }
      case "set_property":
      case "delete_property": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        const content = readText(full);
        if (content === null) return err(`Not found: ${args.path}`);
        const key = String(args.key ?? "").trim();
        if (!key) return err("A property name is needed.");
        if (hasInvalidProperties(content)) return err(`The properties of ${args.path} are not valid YAML; they are left as they are.`);
        if (name === "delete_property" && !readProperties(content).some((p) => p.key === key)) return ok(`${args.path} has no property ${key}`);
        const next = name === "set_property" ? setProperty(content, key, args.value ?? null) : deleteProperty(content, key);
        writeText(full, savedText(appSettings(), full, next, content));
        return ok(name === "set_property" ? `Set ${key} in ${rel(vp, full)}` : `Removed ${key} from ${rel(vp, full)}`);
      }

      // --- Bookmarks ---
      case "list_bookmarks": {
        const vp = requireVault();
        let store = loadBookmarks(vp);
        if (appSettings().bookmarksInNotes) store = bookmarksWithFavorites(store, noteFavorites(vp));
        return ok(store.items.map((b) => bookmarkLine(vp, b)).join("\n") || "No bookmarks");
      }
      case "add_bookmark":
      case "remove_bookmark": {
        const vp = requireVault();
        const adding = name === "add_bookmark";
        let kind;
        let target;
        let full = null;
        if (typeof args.query === "string" && args.query.trim()) {
          kind = "search";
          target = args.query.trim();
        } else {
          full = inVault(vp, args.path);
          if (adding && !fs.existsSync(full)) return err(`Not found: ${args.path}`);
          const heading = typeof args.heading === "string" ? args.heading.trim().replace(/^#+\s*/, "") : "";
          kind = heading ? "heading" : fs.existsSync(full) && fs.statSync(full).isDirectory() ? "folder" : "file";
          target = heading ? `${full}#${heading}` : full;
        }
        const settings = appSettings();
        const store = loadBookmarks(vp);
        const listed = hasBookmark(store, kind, target);
        let problem = null;
        if (settings.bookmarksInNotes && kind === "file" && canHoldFavorite(full) && fs.existsSync(full)) {
          if (adding) problem = setFavorite(full, true);
          else {
            const content = readText(full);
            const current = content && !hasInvalidProperties(content) ? readProperties(content).find((p) => p.key === FAVORITE_PROPERTY) : null;
            if (current && favoriteValue(current.value) === true) problem = setFavorite(full, false);
          }
        }
        if (adding && !listed) saveBookmarks(vp, { ...store, items: [...store.items, { kind, target }] });
        if (!adding && listed) saveBookmarks(vp, { ...store, items: store.items.filter((b) => !(b.kind === kind && b.target === target)) });
        const shown = bookmarkLine(vp, { kind, target });
        const done = adding ? `Bookmarked ${shown}` : `Removed the bookmark ${shown}`;
        return ok(problem ? `${done}\n(${problem})` : done);
      }

      // --- Knowledge graph ---
      case "get_tags": {
        const vp = requireVault();
        const tagMap = new Map();
        for (const note of listNotes(vp)) {
          const content = readText(note.fullPath);
          if (!content) continue;
          for (const tag of parseTags(content)) {
            if (!tagMap.has(tag)) tagMap.set(tag, []);
            tagMap.get(tag).push(note.path);
          }
        }
        const entries = [...tagMap.entries()].sort((a, b) => b[1].length - a[1].length);
        return ok(entries.map(([tag, files]) => `${tag} (${files.length}): ${files.slice(0, 5).join(", ")}${files.length > 5 ? "..." : ""}`).join("\n") || "No tags");
      }
      case "get_backlinks": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        if (!fs.existsSync(full)) return err(`Not found: ${args.path}`);
        const found = backlinksTo(vp, linkIndex(vp), rel(vp, full), excludedTest(appSettings()));
        return ok(found.map((l) => `${l.path} (line ${l.line})`).join("\n") || "No backlinks");
      }
      case "get_outgoing_links": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        const content = readText(full);
        if (content === null) return err(`Not found: ${args.path}`);
        const links = resolvedLinks(linkIndex(vp), rel(vp, full), content);
        return ok(links.map((l) => (l.file ? `${l.written} → ${l.file}` : `${l.written} (no such file yet)`)).join("\n") || "No outgoing links");
      }
      case "list_tasks": {
        const vp = requireVault();
        const where = typeof args.path === "string" && args.path.trim() ? inVault(vp, args.path) : vp;
        if (!fs.existsSync(where)) return err(`Not found: ${args.path}`);
        const notes = fs.statSync(where).isDirectory()
          ? listNotes(vp, where === vp ? undefined : rel(vp, where))
          : [{ path: rel(vp, where), fullPath: where }];
        const excluded = excludedTest(appSettings());
        const lines = [];
        for (const note of notes) {
          if (where === vp && excluded(note.path)) continue;
          const content = readText(note.fullPath);
          if (!content) continue;
          for (const task of tasksIn(content)) {
            if (task.done && !args.include_done) continue;
            lines.push(`${note.path}:${task.line} ${"  ".repeat(Math.floor(task.depth / 2))}[${task.done ? "x" : " "}] ${task.text}`);
            if (lines.length >= 500) break;
          }
          if (lines.length >= 500) break;
        }
        return ok(lines.join("\n") || (args.include_done ? "No tasks" : "No open tasks"));
      }

      // --- Stats & meta ---
      case "get_vault_stats": {
        const vp = requireVault();
        const notes = listNotes(vp);
        let words = 0, chars = 0;
        for (const note of notes) {
          const content = readText(note.fullPath);
          if (!content) continue;
          words += content.split(/\s+/).filter(Boolean).length;
          chars += content.length;
        }
        return ok(`Vault: ${vp}\nNotes: ${notes.length}\nWords: ${words.toLocaleString()}\nCharacters: ${chars.toLocaleString()}`);
      }
      case "get_note_info": {
        const vp = requireVault();
        const full = inVault(vp, args.path);
        const content = readText(full);
        if (content === null) return err(`Not found: ${args.path}`);
        const words = content.split(/\s+/).filter(Boolean).length;
        const lines = content.split("\n").length;
        const tags = parseTags(content);
        const links = [...new Set(outgoingLinks(content).map((l) => l.target))];
        let props;
        if (hasInvalidProperties(content)) props = "  (not valid YAML)";
        else {
          const list = readProperties(content);
          props = list.length > 0
            ? list.map((p) => `  ${p.key}: ${typeof p.value === "string" ? p.value : JSON.stringify(p.value)}`).join("\n")
            : "  (none)";
        }
        return ok(`Path: ${rel(vp, full)}\nWords: ${words}\nLines: ${lines}\nTags: ${tags.join(", ") || "(none)"}\nLinks: ${links.join(", ") || "(none)"}\nProperties:\n${props}`);
      }

      // --- Daily notes ---
      case "create_daily_note": {
        const vp = requireVault();
        const settings = appSettings();
        const dateStr = typeof args.date === "string" && args.date.trim() ? args.date.trim() : today();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || Number.isNaN(new Date(`${dateStr}T12:00:00`).getTime())) {
          return err(`Not a date of the form YYYY-MM-DD: ${dateStr}`);
        }
        const folder = path.resolve(dailyNoteFolder(vp, settings.dailyNoteFolder));
        const full = inVault(vp, path.join(folder, `${dateStr}.md`));
        const existing = readText(full);
        if (existing !== null) return ok(`Exists: ${rel(vp, full)}\n\n${existing}`);
        // The template's name can depend on the day: Templates/{{dddd}}.
        const templateName = dailyTemplateName(settings.dailyNoteTemplate, dateStr);
        const from = templatePath(vp, templateName);
        const template = from ? readText(from) : null;
        let text;
        if (template === null && args.content) text = String(args.content);
        else {
          text = dailyNoteText(dateStr, template);
          if (args.content) text = `${text}${text.endsWith("\n") ? "" : "\n"}${args.content}`;
        }
        writeText(full, newNoteText(settings, full, text));
        const missing = from && template === null ? `\n(The daily note template "${templateName.trim()}" was not found.)` : "";
        return ok(`Created: ${rel(vp, full)}${missing}`);
      }
      case "get_recent_daily_notes": {
        const vp = requireVault();
        const folder = path.resolve(dailyNoteFolder(vp, appSettings().dailyNoteFolder));
        let names = [];
        try { names = fs.readdirSync(folder); } catch {}
        const count = Number.isFinite(args.count) && args.count > 0 ? Math.floor(args.count) : 7;
        const files = names.filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse().slice(0, count);
        return ok(files.map((f) => rel(vp, path.join(folder, f))).join("\n") || "No daily notes");
      }

      default:
        return err(`Unknown tool: ${name}`);
    }
  } catch (e) {
    return err(e instanceof Error ? e.message : String(e));
  }
});

/** A deleted file's or folder's bookmarks go with it, as in the app. */
function dropBookmarks(vp, full) {
  const store = loadBookmarks(vp);
  const left = removeBookmarkPaths(store, full);
  if (left !== store) saveBookmarks(vp, left);
}

/** Said when the app sends deleted files to the system's trash: this server cannot. */
function systemTrashNote() {
  return appSettings().deletedFiles === "system"
    ? "\n(The app's 'Deleted files' setting uses the system trash; this server always uses Noteriv's trash.)"
    : "";
}

// --- Resources ---

server.setRequestHandler(ListResourcesRequestSchema, async () => {
  try {
    const vp = getActiveVault();
    if (!vp) return { resources: [] };
    const notes = listNotes(path.resolve(vp));
    return {
      resources: notes.slice(0, 200).map((f) => ({
        uri: `note:///${f.path}`,
        name: f.name.replace(/\.(md|markdown)$/i, ""),
        description: f.path,
        mimeType: "text/markdown",
      })),
    };
  } catch {
    return { resources: [] };
  }
});

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const relPath = decodeURI(request.params.uri.replace("note:///", ""));
  const vp = requireVault();
  const content = readText(inVault(vp, relPath));
  if (content === null) throw new Error(`Not found: ${relPath}`);
  return { contents: [{ uri: request.params.uri, mimeType: "text/markdown", text: content }] };
});

// --- Helpers ---
function ok(text) { return { content: [{ type: "text", text }] }; }
function err(text) { return { content: [{ type: "text", text: `Error: ${text}` }], isError: true }; }

// --- Start ---
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  const vp = getActiveVault();
  console.error(`Noteriv MCP server ${VERSION} running${vp ? ` — vault: ${vp}` : " — no vault (use switch_vault)"}`);
}
main().catch((e) => { console.error("MCP server error:", e); process.exit(1); });
