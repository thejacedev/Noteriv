/**
 * Writes src/lib/emoji-list.generated.ts, the emoji of the icon picker with
 * their English names and search words, from Unicode's own files:
 *
 *   node scripts/emoji-list.mjs [folder with ucd/ and cldr/]
 *
 * The folder is /usr/share/unicode when none is given (on Fedora, the packages
 * unicode-ucd and cldr-emoji-annotation). The result is part of the
 * repository, so a build does not need them. Their license is in
 * licenses/Unicode-3.0.txt.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = process.argv[2] ?? "/usr/share/unicode";
const target = fileURLToPath(new URL("../src/lib/emoji-list.generated.ts", import.meta.url));

/** Newer ones are a box, or two pictures beside each other, on many computers. */
const NEWEST = 15.0;

// Each code point that is an emoji: since which version, and whether it is
// drawn as one without being asked to (U+FE0F).
const since = new Map();
const drawnAsEmoji = new Set();
for (const line of readFileSync(`${root}/ucd/emoji/emoji-data.txt`, "utf8").split("\n")) {
  const match = /^([0-9A-F]+)(?:\.\.([0-9A-F]+))?\s*;\s*(\w+)\s*#\s*E(\d+\.\d+)/.exec(line);
  if (!match) continue;
  const [, first, last = first, property, version] = match;
  for (let code = parseInt(first, 16); code <= parseInt(last, 16); code++) {
    if (property === "Emoji") since.set(code, Number(version));
    if (property === "Emoji_Presentation") drawnAsEmoji.add(code);
  }
}

const xmlText = (text) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function annotations(file) {
  const names = new Map();
  const words = new Map();
  for (const [, cp, tts, text] of readFileSync(file, "utf8").matchAll(/<annotation cp="([^"]+)"( type="tts")?>([^<]*)<\/annotation>/g)) {
    (tts ? names : words).set(xmlText(cp), xmlText(text));
  }
  return { names, words };
}
const main = annotations(`${root}/cldr/common/annotations/en.xml`);
const derived = annotations(`${root}/cldr/common/annotationsDerived/en.xml`);

/** Pictures joined to one after version 15.0: a head that shakes, a phoenix, anything that faces right. */
const TOO_NEW = /[\u2194\u2195\u27A1]|\u{1F426}\u200D\u{1F525}|\u{1F34B}\u200D|\u26D3\u200D|\u{1F344}\u200D|\u{1F9D1}\u200D\u{1F9D1}\u200D\u{1F9D2}|\u{1F9D1}\u200D\u{1F9D2}|\u200D\u{1FA70}/u;

/** The emoji with every U+FE0F it needs, or null for a text that is none or that is too new. */
function whole(text) {
  if (/^[0-9#*]\u20E3$/.test(text)) return `${text[0]}\uFE0F\u20E3`;
  const codes = [...text].map((c) => c.codePointAt(0));
  if (codes.length > 1 && TOO_NEW.test(text)) return null;
  let made = "";
  for (const [i, code] of codes.entries()) {
    const char = String.fromCodePoint(code);
    // Joined together, or the letters of a flag.
    if (code === 0x200d || (code >= 0xe0020 && code <= 0xe007f)) made += char;
    else if (!since.has(code) || since.get(code) > NEWEST || code < 0x80) return null;
    // A tone or a kind of hair is a part of another one.
    else if ((code >= 0x1f3fb && code <= 0x1f3ff) || (code >= 0x1f9b0 && code <= 0x1f9b3 && i === 0)) return null;
    else made += drawnAsEmoji.has(code) ? char : `${char}\uFE0F`;
  }
  return made;
}

// The list follows Unicode's own order, in which each group begins with these.
const GROUPS = [
  ["Smileys", "😀"],
  ["People", "👋"],
  ["Animals and nature", "🐵"],
  ["Food and drink", "🍇"],
  ["Travel and places", "🌍"],
  ["Activities", "🎃"],
  ["Objects", "👓"],
  ["Symbols", "🏧"],
  ["Flags", "🏁"],
];
const order = [...main.names.keys()];
const begins = GROUPS.map(([, first]) => order.indexOf(first));
if (begins.some((at, i) => at < 0 || (i > 0 && at <= begins[i - 1]))) throw new Error(`The order of the file is not the one expected: ${begins}`);

const lines = GROUPS.map(() => []);
const seen = new Set();
function add(group, cp, name, words) {
  const emoji = whole(cp);
  if (!emoji || seen.has(emoji)) return;
  seen.add(emoji);
  const inName = new Set(name.toLowerCase().split(/[^\p{L}\p{N}]+/u));
  const more = [...new Set((words ?? "").toLowerCase().split(/\s*\|\s*/).filter((word) => word && !inName.has(word)))];
  lines[group].push(`${emoji}\t${name}\t${more.join(" ")}`);
}
order.forEach((cp, i) => {
  // The end of the file is money and the like, and the keys of a phone.
  const group = begins.findLastIndex((at) => i >= at);
  if (group >= 0) add(/\u20E3/.test(cp) ? 7 : group, cp, main.names.get(cp), main.words.get(cp));
});
for (const [cp, name] of derived.names) {
  if (/^flag: /.test(name)) add(8, cp, name.slice(6), `flag | ${derived.words.get(cp) ?? ""}`);
  else if (/^keycap: /.test(name)) add(7, cp, name, derived.words.get(cp));
}

const text = lines.map((group, i) => `  [${JSON.stringify(GROUPS[i][0])}, ${JSON.stringify(group.join("\n"))}],`).join("\n");
writeFileSync(target, `// Made by scripts/emoji-list.mjs from data files of Unicode, Inc. Not to be edited by hand.
// Copyright © 1991-2026 Unicode, Inc. See licenses/Unicode-3.0.txt.

/** The groups of the icon picker. A line is an emoji, its name, and more words to find it by, with tabs between them. */
export const EMOJI_LIST: readonly (readonly [group: string, lines: string])[] = [
${text}
];
`);
console.log(GROUPS.map(([name], i) => `${name}: ${lines[i].length}`).join("\n"));
