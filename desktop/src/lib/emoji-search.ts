/**
 * The emoji of the icon picker (issue 177): in groups, found by their English
 * names and words, and the ones picked last. The list itself is large, so it
 * is only loaded when a picker opens.
 */

import { noteIcon } from "./note-icon";

export interface Emoji {
  char: string;
  name: string;
  /** More words it can be found by, in lower case. */
  words: string;
}

export interface EmojiGroup {
  name: string;
  emoji: Emoji[];
}

/** The groups as they are written in `emoji-list.generated.ts`. */
export function readEmojiList(list: readonly (readonly [string, string])[]): EmojiGroup[] {
  return list.map(([name, lines]) => ({
    name,
    emoji: lines.split("\n").map((line) => {
      const [char, label = "", words = ""] = line.split("\t");
      return { char, name: label, words };
    }),
  }));
}

let loaded: Promise<EmojiGroup[]> | null = null;
export function loadEmoji(): Promise<EmojiGroup[]> {
  loaded ??= import("./emoji-list.generated").then((module) => readEmojiList(module.EMOJI_LIST));
  return loaded;
}

/** How many are shown for a search: more than anyone reads through, and few enough to draw at once. */
const MOST_FOUND = 120;

/**
 * The emoji that have every typed word at the start of one of theirs. Those
 * whose name begins with it come first. A typed or pasted emoji finds itself,
 * also one that is not in the list, such as a hand with a skin tone.
 */
export function searchEmoji(groups: readonly EmojiGroup[], query: string): Emoji[] {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  const all = groups.flatMap((group) => group.emoji);
  const typed = noteIcon(text);
  if (typed) return [all.find((emoji) => emoji.char === typed) ?? { char: typed, name: typed, words: "" }];

  const wanted = text.split(/\s+/);
  const ranked: { emoji: Emoji; rank: number }[] = [];
  for (const emoji of all) {
    const name = emoji.name.toLowerCase();
    const words = `${name} ${emoji.words}`.split(/[^\p{L}\p{N}]+/u);
    if (!wanted.every((want) => words.some((word) => word.startsWith(want)))) continue;
    const rank = name === text ? 0 : name.startsWith(text) ? 1 : wanted.every((want) => name.includes(want)) ? 2 : 3;
    ranked.push({ emoji, rank });
  }
  return ranked.sort((a, b) => a.rank - b.rank).slice(0, MOST_FOUND).map((found) => found.emoji);
}

const RECENT_KEY = "noteriv-recent-emoji";
const MOST_RECENT = 18;

/** The emoji picked last, the newest first. */
export function recentEmoji(storage: Pick<Storage, "getItem">): string[] {
  try {
    const saved: unknown = JSON.parse(storage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((char) => typeof char === "string" && noteIcon(char) === char).slice(0, MOST_RECENT) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(storage: Pick<Storage, "getItem" | "setItem">, char: string): void {
  const next = [char, ...recentEmoji(storage).filter((other) => other !== char)].slice(0, MOST_RECENT);
  try {
    storage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {}
}
