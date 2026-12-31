import { describe, expect, it } from "vitest";
import { EMOJI_LIST } from "../emoji-list.generated";
import { readEmojiList, recentEmoji, rememberEmoji, searchEmoji } from "../emoji-search";
import { noteIcon } from "../note-icon";

const groups = readEmojiList(EMOJI_LIST);
const all = groups.flatMap((g) => g.emoji);
const found = (query: string) => searchEmoji(groups, query).map((e) => e.char);

describe("the emoji list", () => {
  it("has nine groups, and every emoji once", () => {
    expect(groups).toHaveLength(9);
    expect(all.length).toBeGreaterThan(1700);
    expect(new Set(all.map((e) => e.char)).size).toBe(all.length);
  });

  it("only has emoji that are shown as a note's icon, whole", () => {
    expect(all.filter((e) => noteIcon(e.char) !== e.char).map((e) => e.char)).toEqual([]);
    expect(all.filter((e) => !e.name).map((e) => e.char)).toEqual([]);
  });

  it("asks for the picture where the character alone is drawn as text", () => {
    const chars = new Set(all.map((e) => e.char));
    for (const char of ["❤️", "✏️", "🏳️‍🌈", "1️⃣", "🇩🇪", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "💼", "🧑‍💻"]) expect(chars.has(char), char).toBe(true);
    for (const char of ["❤", "✏", "1", "♯", "€", "🏽"]) expect(chars.has(char), char).toBe(false);
  });

  it("leaves out what is newer than the fonts of most computers", () => {
    const chars = all.map((e) => e.char).join(" ");
    for (const char of ["🫩", "🛘", "🙂‍↔️", "🐦‍🔥", "➡️‍"]) expect(chars.includes(char), char).toBe(false);
  });
});

describe("searchEmoji", () => {
  it("finds an emoji by its name first, and then by its other words", () => {
    expect(found("briefcase")[0]).toBe("💼");
    expect(found("office")).toContain("💼");
    expect(found("dog")[0]).toBe("🐕");
    expect(found("germany")).toEqual(["🇩🇪"]);
    expect(found("flag germ")).toEqual(["🇩🇪"]);
  });

  it("takes the start of a word, not its middle", () => {
    expect(found("rock")).toContain("🚀");
    expect(found("ocket")).toEqual([]);
  });

  it("finds a typed emoji, also one that is not in the list", () => {
    expect(found(" 💼 ")).toEqual(["💼"]);
    expect(found("👍🏽")).toEqual(["👍🏽"]);
  });

  it("is empty for nothing typed and for nonsense", () => {
    expect(found("  ")).toEqual([]);
    expect(found("qqqq")).toEqual([]);
    expect(found("(")).toEqual([]);
  });
});

describe("the emoji picked last", () => {
  const storage = () => {
    const kept = new Map<string, string>();
    return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
  };

  it("are the newest first, each once, and not more than a few", () => {
    const s = storage();
    for (const emoji of all.slice(0, 30)) rememberEmoji(s, emoji.char);
    rememberEmoji(s, all[25].char);
    expect(recentEmoji(s)).toHaveLength(18);
    expect(recentEmoji(s).slice(0, 2)).toEqual([all[25].char, all[29].char]);
  });

  it("survive whatever else is kept under their name", () => {
    for (const text of ["", "{", "7", '["a", 3, "💼", "💼💼"]']) {
      expect(recentEmoji({ getItem: () => text })).toEqual(text.startsWith("[") ? ["💼"] : []);
    }
  });
});
