/**
 * Suggestions for a #tag while it is typed (issue 81).
 *
 * The tags come from the whole vault, from the body of notes and from their
 * `tags` property, and are listed by how many notes use them. The note being
 * written counts as it is in the editor, not as it was last saved, so a tag
 * half typed and saved by auto-save is not suggested back.
 *
 * A `#` only starts suggestions where it starts a tag: after a space or at the
 * start of a line. At the start of a line a letter has to follow first, since
 * `# ` there begins a heading. Nothing is suggested in a heading, in code or
 * in the properties.
 */

import type { CompletionContext, CompletionResult, Completion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

import { loadVaultIndex, parseProperties, toTagList } from "./vault-index";
import { parseTags } from "./tag-utils";
import { notePathFacet } from "./note-path";

export interface TagCount {
  tag: string;
  count: number;
}

/** The tag being typed just before the cursor: where its name starts and what is typed of it. */
export function tagBeforeCursor(lineText: string, column: number): { start: number; typed: string } | null {
  const before = lineText.slice(0, column);
  const match = before.match(/(^|\s)#([a-zA-Z][\w/-]*)?$/);
  if (!match) return null;
  const typed = match[2] ?? "";
  const hashAt = before.length - typed.length - 1;
  // `#` at the start of a line, with nothing behind it yet, may be a heading.
  if (!typed && !before.slice(0, hashAt).trim()) return null;
  // A heading line: tags in it are not tags.
  if (/^\s{0,3}#{1,6}\s/.test(lineText)) return null;
  return { start: hashAt + 1, typed };
}

/**
 * The tags to offer for what is typed, best first: those that start with it,
 * then those that have it inside (a nested tag's last part, say), each group
 * by how many notes use the tag. Case does not matter for the match.
 */
export function rankTags(tags: TagCount[], typed: string, limit = 50): TagCount[] {
  const query = typed.toLowerCase();
  const byUse = (a: TagCount, b: TagCount) => b.count - a.count || a.tag.localeCompare(b.tag);
  const starts: TagCount[] = [];
  const inside: TagCount[] = [];
  for (const t of tags) {
    const name = t.tag.toLowerCase();
    // What is typed in full is not offered back as it is.
    if (t.tag === typed) continue;
    if (!query || name.startsWith(query)) starts.push(t);
    else if (name.includes(query)) inside.push(t);
  }
  return [...starts.sort(byUse), ...inside.sort(byUse)].slice(0, limit);
}

/** Counts the notes for each tag: the vault as saved, with the open note as it is now. */
export function countTags(saved: { filePath: string; allTags: string[] }[], openPath: string, openTags: string[]): TagCount[] {
  const counts = new Map<string, number>();
  const add = (tag: string) => counts.set(tag, (counts.get(tag) ?? 0) + 1);
  for (const note of saved) {
    if (openPath && samePath(note.filePath, openPath)) continue;
    for (const tag of new Set(note.allTags)) add(tag);
  }
  for (const tag of new Set(openTags)) add(tag);
  return [...counts].map(([tag, count]) => ({ tag, count }));
}

const samePath = (a: string, b: string) => a.replace(/\\/g, "/") === b.replace(/\\/g, "/");

/** The tags of the note in the editor, without the one being typed. */
export function openNoteTags(state: EditorState, typedFrom: number, typedTo: number): string[] {
  const text = state.doc.sliceString(0, typedFrom - 1) + " " + state.doc.sliceString(typedTo);
  const tags = parseTags(text).map((t) => t.replace(/^#/, ""));
  const front = text.match(/^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/);
  if (front) {
    const properties = parseProperties(front[1]);
    for (const tag of toTagList(properties.tags ?? properties.tag)) if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** Whether a position is in code or in the properties, where a # is not a tag (nor a `==` a highlight). */
export function inCodeOrProperties(state: EditorState, pos: number, code = /Code|Comment/): boolean {
  const start = syntaxTree(state).resolveInner(pos, -1);
  for (let node: typeof start | null = start; node; node = node.parent) {
    if (code.test(node.name)) return true;
  }
  const doc = state.doc;
  if (doc.lines > 1 && doc.line(1).text.trim() === "---") {
    const here = doc.lineAt(pos).number;
    for (let n = 2; n <= doc.lines; n++) {
      const text = doc.line(n).text.trim();
      if (text === "---" || text === "...") return here < n;
    }
    return true;
  }
  return false;
}

let cache: { vaultPath: string; notes: { filePath: string; allTags: string[] }[] } = { vaultPath: "", notes: [] };

/** A completion source for tags, for an editor in the vault at `vaultPath`. */
export function tagCompletions(vaultPath: string) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const line = context.state.doc.lineAt(context.pos);
    const found = tagBeforeCursor(line.text, context.pos - line.from);
    if (!found) return null;
    if (inCodeOrProperties(context.state, context.pos)) return null;

    const from = line.from + found.start;
    // The vault index is cached for a few seconds, so this is one call while typing.
    const notes = await loadVaultIndex(vaultPath);
    if (context.aborted) return null;
    if (notes.length || cache.vaultPath !== vaultPath) cache = { vaultPath, notes };

    const openPath = context.state.facet(notePathFacet);
    const tags = countTags(cache.notes, openPath, openNoteTags(context.state, from, context.pos));
    const ranked = rankTags(tags, found.typed);
    if (ranked.length === 0) return null;

    const options: Completion[] = ranked.map((t) => ({
      label: t.tag,
      displayLabel: `#${t.tag}`,
      detail: t.count === 1 ? "1 note" : `${t.count} notes`,
      type: "keyword",
      apply: (view, _completion, applyFrom, applyTo) => {
        // The rest of a tag already written after the cursor is replaced too.
        const after = view.state.doc.sliceString(applyTo, view.state.doc.lineAt(applyTo).to);
        const rest = after.match(/^[\w/-]*/)?.[0].length ?? 0;
        const next = view.state.doc.sliceString(applyTo + rest, applyTo + rest + 1);
        const insert = t.tag + (next && /\s/.test(next) ? "" : " ");
        view.dispatch({
          changes: { from: applyFrom, to: applyTo + rest, insert },
          selection: { anchor: applyFrom + insert.length },
          userEvent: "input.complete",
        });
      },
    }));

    return { from, options, filter: false };
  };
}
