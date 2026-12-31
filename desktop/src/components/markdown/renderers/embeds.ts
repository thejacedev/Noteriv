import type { InlineContext, InlineRenderer, InlineReplacement } from "../types";
import { MEDIA_ELEMENT, markdownToHTML } from "@/lib/markdown-to-html";
import { noteDirection, type TextDirection } from "@/lib/text-direction";
import { noteFontValue, noteFonts } from "@/lib/note-font";
import { wantFonts } from "@/lib/vault-fonts";
import {
  drawTaskBoxes,
  embedTitle,
  extractEmbedSection,
  parseEmbed,
  truncateEmbed,
  unescapeHtml,
  type ParsedEmbed,
} from "@/lib/embed-utils";
import { localImageTag, vaultImagePath } from "./images";
import { looseFilePath } from "@/lib/vault-links";
import { localMediaTag, playerOrNote } from "./media-player";
import { baseEmbedTag, scheduleBaseEmbeds } from "./base-block";
import { loadVaultIndex } from "@/lib/vault-index";
import { linkOpenTag } from "./links";
import { folderOf, joinPath } from "@/lib/link-resolve";
import { NOTE_PATH_ATTRIBUTE } from "@/lib/note-path";
import { onLinkIndexChange, peekLinkIndex, vaultRelative } from "@/lib/vault-links";

/**
 * Obsidian-style embeds: `![[Note]]`, `![[Note#Heading]]`, `![[image.png|160]]`.
 *
 * A renderer's `find()` is synchronous, but resolving an embed needs the vault's
 * file list and the embedded note's text. Those are loaded in the background
 * and kept here; `find()` renders from what is loaded and shows a plain link
 * until then. When something arrives, `onEmbedDataChange` listeners are told so
 * the editor can render again.
 */

// ── Change notification ─────────────────────────────────────────────

type Listener = () => void;
const listeners = new Set<Listener>();
let notifyQueued = false;

/** Subscribe to "embed data loaded or changed". Returns the unsubscribe function. */
export function onEmbedDataChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyChanged() {
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => {
    notifyQueued = false;
    listeners.forEach((listener) => listener());
  });
}

// ── Vault data, loaded in the background ────────────────────────────

const NOTE_LIST_TTL = 10_000;
const NOTE_TEXT_TTL = 5_000;
const ATTACHMENT_LIST_TTL = 30_000;
const MAX_FOLDERS_SCANNED = 3_000;

interface NoteEntry {
  filePath: string;
  /** Lower-cased name without extension. */
  name: string;
  /** Lower-cased path inside the vault, without extension. */
  rel: string;
}

interface Loaded<T> {
  vaultPath: string;
  value: T;
  loadedAt: number;
}

let noteList: Loaded<NoteEntry[]> | null = null;
let noteListLoading = false;

/** File name (lower case) and vault-relative path (lower case) to absolute path. */
let attachments: Loaded<Map<string, string>> | null = null;
let attachmentsLoading = false;

const noteText = new Map<string, { text: string | null; loadedAt: number }>();
const noteTextLoading = new Set<string>();

function currentVaultPath(): string | null {
  if (typeof document === "undefined") return null;
  return document.querySelector("[data-vault-path]")?.getAttribute("data-vault-path") ?? null;
}

const stripNoteExtension = (path: string) => path.replace(/\.(md|markdown)$/i, "");
const forwardSlashes = (path: string) => path.replace(/\\/g, "/");

function getNotes(vaultPath: string): NoteEntry[] | null {
  const fresh = noteList && noteList.vaultPath === vaultPath;
  if ((!fresh || Date.now() - noteList!.loadedAt > NOTE_LIST_TTL) && !noteListLoading) {
    noteListLoading = true;
    window.electronAPI
      ?.listAllFiles(vaultPath)
      .then((files) => {
        const value = files.map((f) => ({
          filePath: f.filePath,
          name: stripNoteExtension(forwardSlashes(f.filePath).split("/").pop() || "").toLowerCase(),
          rel: stripNoteExtension(forwardSlashes(f.relativePath)).toLowerCase(),
        }));
        const before = noteList && noteList.vaultPath === vaultPath ? noteList.value : null;
        const changed =
          !before ||
          before.length !== value.length ||
          before.some((entry, i) => entry.filePath !== value[i].filePath);
        noteList = { vaultPath, value, loadedAt: Date.now() };
        if (changed) notifyChanged();
      })
      .catch(() => {})
      .finally(() => {
        noteListLoading = false;
      });
  }
  return fresh ? noteList!.value : null;
}

/** Same matching as a click on a wiki link: by name, or by path inside the vault. */
/** Each note's other names (its `aliases` property), lower case, to the note's path. */
let aliasList: Loaded<Map<string, string>> | null = null;
let aliasListLoading = false;

function getAliases(vaultPath: string): Map<string, string> | null {
  const fresh = aliasList && aliasList.vaultPath === vaultPath;
  if ((!fresh || Date.now() - aliasList!.loadedAt > NOTE_LIST_TTL) && !aliasListLoading) {
    aliasListLoading = true;
    loadVaultIndex(vaultPath)
      .then((notes) => {
        const value = new Map<string, string>();
        for (const note of notes) {
          for (const alias of note.aliases) {
            const key = alias.trim().toLowerCase();
            // The first note in the list keeps a name two notes both claim, as a link does.
            if (key && !value.has(key)) value.set(key, note.filePath);
          }
        }
        const before = aliasList && aliasList.vaultPath === vaultPath ? aliasList.value : null;
        const changed =
          !before || before.size !== value.size || [...value].some(([key, path]) => before.get(key) !== path);
        aliasList = { vaultPath, value, loadedAt: Date.now() };
        if (changed) notifyChanged();
      })
      .catch(() => {})
      .finally(() => {
        aliasListLoading = false;
      });
  }
  return fresh ? aliasList!.value : null;
}

/** The note an embed names: by its name or path, or failing that by one of its aliases. */
function findNote(notes: NoteEntry[], file: string, vaultPath?: string): NoteEntry | null {
  const wanted = stripNoteExtension(forwardSlashes(file)).toLowerCase();
  const direct = notes.find((n) => n.name === wanted || n.rel === wanted);
  if (direct || !vaultPath) return direct ?? null;
  const byAlias = getAliases(vaultPath)?.get(wanted);
  return byAlias ? notes.find((n) => n.filePath === byAlias) ?? null : null;
}

/**
 * The file an embed names by a path from its own note, `![[./photo.png]]`
 * or `![[../Notes/Plan]]`, as a path inside the vault. Null for any other
 * target, when nothing is at the end of the path, and until the vault's
 * files are loaded; the embed is then found by name, as it always was.
 */
function fileBesideNote(vaultPath: string, notePath: string | undefined, file: string): string | null {
  const target = forwardSlashes(file).trim();
  if (!notePath || !(target.startsWith("./") || target.startsWith("../"))) return null;
  const from = vaultRelative(vaultPath, notePath);
  if (from === null) return null;
  return peekLinkIndex(vaultPath)?.fileAt(joinPath(folderOf(from), target)) ?? null;
}

// The list of files arriving, or changing, can change where a link leads.
onLinkIndexChange(notifyChanged);

function getNoteText(filePath: string): string | null | undefined {
  const cached = noteText.get(filePath);
  if ((!cached || Date.now() - cached.loadedAt > NOTE_TEXT_TTL) && !noteTextLoading.has(filePath)) {
    noteTextLoading.add(filePath);
    window.electronAPI
      ?.readFile(filePath)
      .then((text) => {
        const changed = !cached || cached.text !== text;
        noteText.set(filePath, { text, loadedAt: Date.now() });
        if (changed) notifyChanged();
      })
      .catch(() => {})
      .finally(() => {
        noteTextLoading.delete(filePath);
      });
  }
  // undefined: not loaded yet. null: the file could not be read.
  return cached ? cached.text : undefined;
}

/** Walk the vault for files that are not notes, so `![[photo.png]]` finds them by name. */
async function scanAttachments(vaultPath: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const root = forwardSlashes(vaultPath).replace(/\/+$/, "");
  const queue: string[] = [vaultPath];
  let scanned = 0;

  while (queue.length > 0 && scanned < MAX_FOLDERS_SCANNED) {
    const dir = queue.shift()!;
    scanned++;
    let entries: { name: string; path: string; isDirectory: boolean }[] = [];
    try {
      entries = (await window.electronAPI?.readDir(dir)) ?? [];
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      if (entry.isDirectory) {
        queue.push(entry.path);
        continue;
      }
      if (/\.(md|markdown)$/i.test(entry.name)) continue;
      const rel = forwardSlashes(entry.path).slice(root.length + 1).toLowerCase();
      found.set(rel, entry.path);
      // The walk is breadth-first, so the shallowest file wins a shared name.
      const name = entry.name.toLowerCase();
      if (!found.has(name)) found.set(name, entry.path);
    }
  }
  return found;
}

function getAttachments(vaultPath: string): Map<string, string> | null {
  const fresh = attachments && attachments.vaultPath === vaultPath;
  if ((!fresh || Date.now() - attachments!.loadedAt > ATTACHMENT_LIST_TTL) && !attachmentsLoading) {
    attachmentsLoading = true;
    scanAttachments(vaultPath)
      .then((value) => {
        const before = attachments && attachments.vaultPath === vaultPath ? attachments.value : null;
        const changed =
          !before ||
          before.size !== value.size ||
          [...value].some(([key, path]) => before.get(key) !== path);
        attachments = { vaultPath, value, loadedAt: Date.now() };
        if (changed) notifyChanged();
      })
      .catch(() => {})
      .finally(() => {
        attachmentsLoading = false;
      });
  }
  return fresh ? attachments!.value : null;
}

// ── HTML ────────────────────────────────────────────────────────────

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The plain link shown for targets that are not rendered inline, or not loaded yet. */
function chip(label: string, extraClass = ""): string {
  const cls = extraClass ? `md-embed ${extraClass}` : "md-embed";
  return `<span class="${cls}"><span class="md-embed-icon">&#8689;</span> ${escapeHtml(label)}</span>`;
}

/**
 * Render a note's markdown for display inside an embed. `notePath` is the
 * embedded note: the paths in it start from its folder, not from the folder
 * of the note it is shown in.
 */
function renderEmbeddedMarkdown(markdown: string, vaultPath: string, notePath: string): string {
  const { text, hiddenLines } = truncateEmbed(markdown);
  let html = drawTaskBoxes(markdownToHTML(text));

  // The converter leaves wiki links as text. Make them (and nested embeds,
  // which are not expanded again) into links the app's click handler opens.
  html = html.replace(/!?\[\[([^\]|<>]+)(?:\|([^\]<>]+))?\]\]/g, (_all, target: string, alias?: string) => {
    const label = alias ?? target;
    return `<span class="md-wikilink" data-target="${target}">${label}</span>`;
  });

  // Markdown links to notes and files open the way they do in the editor.
  html = html.replace(/<a href="([^"]*)">/g, (_all, href: string) => linkOpenTag(unescapeHtml(href)));

  // Images given by a path inside the vault are loaded the way the editor loads them.
  html = html.replace(/<img src="([^"]*)" alt="([^"]*)"[^>]*>/g, (all, src: string, alt: string) => {
    if (/^(https?:|data:|file:)/i.test(src)) return all;
    const absolute = vaultImagePath(vaultPath, notePath, unescapeHtml(src));
    if (!absolute) return all;
    return localImageTag(absolute, alt.replace(/&quot;/g, '"').replace(/&amp;/g, "&"), "", "md-embed-img");
  });

  // So are sound and video: a player that reads the file when it is started.
  html = html.replace(MEDIA_ELEMENT, (all, kind: "audio" | "video", src: string, label: string) => {
    const name = unescapeHtml(label) || unescapeHtml(src).split("/").pop() || "";
    if (/^(https?:|data:|file:)/i.test(src)) return playerOrNote(all, name);
    const absolute = vaultImagePath(vaultPath, notePath, unescapeHtml(src));
    if (!absolute) return playerOrNote(all, name);
    return localMediaTag(absolute, kind, name);
  });

  if (hiddenLines > 0) {
    html += `<div class="embed-truncated">… ${hiddenLines} more lines</div>`;
  }
  return html;
}

/**
 * `notePath` is the embedded note, when it was found. Its text is marked as
 * belonging to it, so that a click on a link in it is read from its folder.
 * The title above is a link in the note that holds the embed, and is not.
 * `dir` is the direction that note runs in and `font` what it is written in,
 * which can both be others than here.
 */
function noteEmbedHtml(embed: ParsedEmbed, body: string, notePath?: string, dir?: TextDirection, font?: string | null): string {
  const note =
    (notePath ? ` ${NOTE_PATH_ATTRIBUTE}="${escapeHtml(notePath)}"` : "") + (dir ? ` dir="${dir}"` : "") +
    (font ? ` style="--text-font: ${escapeHtml(font)}"` : "");
  return (
    `<div class="embed-container">` +
    `<div class="embed-header embed-header-clickable">` +
    `<span class="embed-icon">&#8689;</span>` +
    `<span class="embed-title md-wikilink" data-target="${escapeHtml(embed.target)}">${escapeHtml(embedTitle(embed))}</span>` +
    `</div>` +
    `<div class="embed-content"${note}>${body}</div>` +
    `</div>`
  );
}

function sizeStyle(embed: ParsedEmbed): string {
  if (!embed.width) return "";
  return ` style="width:${embed.width}px${embed.height ? `;height:${embed.height}px` : ""}"`;
}

// ── Renderer ────────────────────────────────────────────────────────

export const embedRenderer: InlineRenderer = {
  name: "embeds",
  priority: 7,

  find(text: string, offset: number, context?: InlineContext): InlineReplacement[] {
    const results: InlineReplacement[] = [];
    const regex = /!\[\[([^\]]+)\]\]/g;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = offset + match.index;
      const to = from + match[0].length;
      const embed = parseEmbed(match[1]);
      const vaultPath = currentVaultPath();
      // A target written as a path from this note, when a file is there.
      const beside = vaultPath ? fileBesideNote(vaultPath, context?.notePath, embed.file) : null;
      // A note opened from outside the vault (issue 130) shows what lies beside it.
      const loose = /^(image|audio|video)$/.test(embed.kind)
        ? looseFilePath(vaultPath, context?.notePath, forwardSlashes(embed.file).trim())
        : null;

      // Images render inline wherever they are written.
      if (embed.kind === "image" && (vaultPath || loose)) {
        const files = beside || loose ? null : getAttachments(vaultPath!);
        const wanted = forwardSlashes(embed.file).toLowerCase();
        const path = loose ?? (beside ? `${vaultPath}/${beside}` : files?.get(wanted) ?? files?.get(wanted.split("/").pop() || ""));
        if (path) {
          const img = localImageTag(path, embed.file, sizeStyle(embed), "md-embed-img");
          results.push({ from, to, html: img, className: "md-embed-wrapper md-embed-image" });
        } else {
          // Still scanning the vault, or no such file.
          results.push({
            from,
            to,
            html: chip(match[1], files ? "md-embed-missing" : ""),
            className: "md-embed-wrapper",
          });
        }
        continue;
      }

      // Sound and video play in place; a PDF is a card that opens it at its page.
      if ((embed.kind === "audio" || embed.kind === "video" || embed.kind === "pdf") && (vaultPath || loose)) {
        const files = beside || loose ? null : getAttachments(vaultPath!);
        const wanted = forwardSlashes(embed.file).toLowerCase();
        const path = loose ?? (beside ? `${vaultPath}/${beside}` : files?.get(wanted) ?? files?.get(wanted.split("/").pop() || ""));
        if (!path) {
          results.push({
            from,
            to,
            html: chip(match[1], files ? "md-embed-missing" : ""),
            className: "md-embed-wrapper",
          });
        } else if (embed.kind === "pdf") {
          const label = embed.page ? `${embed.file}, page ${embed.page}` : embed.file;
          results.push({
            from,
            to,
            html:
              `<span class="md-embed md-embed-pdf md-wikilink" data-target="${escapeHtml(embed.target)}">` +
              `<span class="md-embed-icon">&#128196;</span> ${escapeHtml(label)}</span>`,
            className: "md-embed-wrapper",
          });
        } else {
          results.push({
            from,
            to,
            html: localMediaTag(path, embed.kind, embed.file),
            className: `md-embed-wrapper md-embed-${embed.kind}`,
            media: "player",
          });
        }
        continue;
      }

      // A note is shown inline only when the embed is the whole line; in the
      // middle of a sentence it stays a link.
      const wholeLine = text.trim() === match[0];

      // A base file shows its views, or the one named after the "#".
      if (embed.kind === "base" && vaultPath && wholeLine) {
        const files = getAttachments(vaultPath);
        const wanted = forwardSlashes(embed.file).toLowerCase();
        const path = files?.get(wanted) ?? files?.get(wanted.split("/").pop() || "");
        if (path) {
          const view = embed.anchor?.type === "heading" ? embed.anchor.text : null;
          results.push({
            from,
            to,
            html: baseEmbedTag(path, view, embed.file),
            className: "md-embed-wrapper md-embed-block",
          });
          scheduleBaseEmbeds();
        } else {
          results.push({ from, to, html: chip(match[1], files ? "md-embed-missing" : ""), className: "md-embed-wrapper" });
        }
        continue;
      }
      if (embed.kind === "note" && vaultPath && wholeLine) {
        const notes = getNotes(vaultPath);
        const besideRel = beside ? stripNoteExtension(beside).toLowerCase() : null;
        const note =
          notes && embed.file
            ? (besideRel !== null ? notes.find((n) => n.rel === besideRel) : null) ??
              findNote(notes, embed.file, vaultPath)
            : null;
        const content = note ? getNoteText(note.filePath) : undefined;

        if (notes && embed.file && !note) {
          const body = `<div class="embed-not-found">No note called “${escapeHtml(embed.file)}”</div>`;
          results.push({ from, to, html: noteEmbedHtml(embed, body), className: "md-embed-wrapper md-embed-block" });
          continue;
        }
        if (note && content !== undefined) {
          let body: string;
          if (content === null) {
            body = `<div class="embed-error">This note could not be read</div>`;
          } else {
            const section = extractEmbedSection(content, embed.anchor);
            body =
              section === null
                ? `<div class="embed-not-found">Nothing in this note matches “${escapeHtml(embed.target)}”</div>`
                : renderEmbeddedMarkdown(section, vaultPath, note.filePath);
          }
          wantFonts(noteFonts(content ?? ""));
          results.push({
            from,
            to,
            html: noteEmbedHtml(embed, body, note.filePath, noteDirection(content ?? ""), noteFontValue(content ?? "")),
            className: "md-embed-wrapper md-embed-block",
            // A note with a recording or a video in it: see `media` in types.ts.
            ...(/ data-local-media="|<(video|audio) /.test(body) ? { media: "inside" as const } : {}),
          });
          continue;
        }
      }

      // Not loaded yet, a file with its own viewer, or an embed inside a line.
      // It is a link all the same: a click opens what it points at.
      results.push({
        from,
        to,
        html: `<span class="md-wikilink" data-target="${escapeHtml(embed.target)}">${chip(match[1])}</span>`,
        className: "md-embed-wrapper",
      });
    }

    return results;
  },
};
