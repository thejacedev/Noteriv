/**
 * The fonts in the vault's `.noteriv/fonts` folder (issue 191), so that a font
 * can be used without installing it on the computer.
 *
 * The backend says what each file is (`fonts.rs`). Here the files are put
 * together to families, and those that a setting or a note names are given to
 * the web view under the family's name. The others are only listed: a folder
 * can hold far more fonts than anyone uses at once.
 */
import { plainFontName } from "./font-stacks";

export interface FontFile {
  /** The path inside the fonts folder, with `/` between folders. */
  file: string;
  size: number;
  modified: number;
  face?: {
    family: string;
    style: string;
    /** The lightest and the heaviest weight in the file. */
    weight: [number, number];
    /** In percent of the normal width. */
    width: [number, number];
    italic: boolean;
    /** Has colors of its own, as an emoji font does. */
    color: boolean;
  };
  /** Why the file cannot be used. */
  problem?: string;
}

type FontWithFace = FontFile & { face: NonNullable<FontFile["face"]> };

export interface FontFamily {
  /** What it is called in a setting, in a note's `font` property and in styles. */
  name: string;
  files: FontWithFace[];
  color: boolean;
}

/** Names that mean something else to a style or to a setting, and the fonts the app has itself. */
const TAKEN = new Set([
  "inter",
  "jetbrains mono",
  "system",
  "serif",
  "sans-serif",
  "mono",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "inherit",
  "initial",
  "unset",
]);

/** What a family of the vault is called in the app: its own name, unless that one is taken. */
export function vaultFontName(family: string): string {
  const name = plainFontName(family) || "Font";
  return TAKEN.has(name.toLowerCase()) ? `${name} (vault)` : name;
}

const FORMATS = ["ttf", "otf", "woff2", "woff"];
const formatOf = (file: string) => FORMATS.indexOf(file.slice(file.lastIndexOf(".") + 1).toLowerCase());
const stemOf = (file: string) => file.slice(file.lastIndexOf("/") + 1, file.lastIndexOf(".")).toLowerCase();

/**
 * The files of a family that say something the others do not. A downloaded
 * font mostly comes in several forms at once: the same file as TTF and as
 * WOFF2, and one variable file beside a file for each weight. Files that
 * differ in name only (one for each script, as from a web font kit) all stay.
 */
function withoutDoubles(files: FontWithFace[]): FontWithFace[] {
  const slot = ({ face }: FontWithFace) => `${face.italic} ${face.width.join("-")}`;
  const variable = files.filter(({ face }) => face.weight[0] < face.weight[1]);
  const kept = new Map<string, FontWithFace>();
  for (const font of [...files].sort((a, b) => formatOf(a.file) - formatOf(b.file) || a.file.length - b.file.length)) {
    const [low, high] = font.face.weight;
    const inVariable =
      low === high && variable.some((other) => slot(other) === slot(font) && other.face.weight[0] <= low && high <= other.face.weight[1]);
    const key = `${stemOf(font.file)} ${slot(font)} ${low}-${high}`;
    if (!inVariable && !kept.has(key)) kept.set(key, font);
  }
  return [...kept.values()].sort((a, b) => a.face.weight[0] - b.face.weight[0] || Number(a.face.italic) - Number(b.face.italic));
}

/** The files as families, by name. */
export function fontFamilies(files: FontFile[]): FontFamily[] {
  const families = new Map<string, FontFamily>();
  for (const font of files) {
    if (!font.face) continue;
    const name = vaultFontName(font.face.family);
    const family = families.get(name.toLowerCase()) ?? { name, files: [], color: false };
    family.files.push(font as FontWithFace);
    family.color ||= font.face.color;
    families.set(name.toLowerCase(), family);
  }
  return [...families.values()]
    .map((family) => ({ ...family, files: withoutDoubles(family.files) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Fonts for emoji: those with colors, and the few without that say so in their name. */
export function isEmojiFont(family: FontFamily): boolean {
  return family.color || /emoji/i.test(family.name);
}

const WEIGHT_NAMES: [number, string][] = [
  [100, "Thin"], [200, "Extra Light"], [300, "Light"], [400, "Regular"], [500, "Medium"],
  [600, "Semi Bold"], [700, "Bold"], [800, "Extra Bold"], [900, "Black"],
];

/** What a family has, in words: "Regular, Bold, Italic", or "all weights from 100 to 900". */
export function familyStyles(family: FontFamily): string {
  const parts: string[] = [];
  const add = (part: string) => {
    if (!parts.includes(part)) parts.push(part);
  };
  for (const italic of [false, true]) {
    for (const { face } of family.files.filter((font) => font.face.italic === italic)) {
      const [low, high] = face.weight;
      const nearest = WEIGHT_NAMES.reduce((best, entry) => (Math.abs(entry[0] - low) < Math.abs(best[0] - low) ? entry : best))[1];
      const name = low < high ? `weights ${low} to ${high}` : nearest;
      add(!italic ? name : name === "Regular" ? "Italic" : `${name} Italic`);
    }
  }
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The file that text of a weight is drawn with, chosen as a style sheet does. */
function fileFor(files: FontWithFace[], weight: number): FontWithFace | null {
  const rank = ({ face: { weight: [low, high] } }: FontWithFace): number => {
    if (low <= weight && weight <= high) return 0;
    const lighter = high < weight;
    const away = lighter ? weight - high : low - weight;
    // Text of a normal weight looks at medium first, then lighter, then heavier; bold text looks heavier first.
    if (weight >= 400 && weight <= 500) return !lighter && low <= 500 ? away : lighter ? 1000 + away : 2000 + away;
    return lighter === (weight < 400) ? away : 1000 + away;
  };
  return files.reduce<FontWithFace | null>((best, font) => (!best || rank(font) < rank(best) ? font : best), null);
}

/** Up to here every file of a family is loaded. */
const WHOLE_FAMILY_BYTES = 24 * 1024 * 1024;

/** The files of a family to load: all of them, or for a very large one those the app's own weights are drawn with. */
export function filesToLoad(family: FontFamily): FontWithFace[] {
  const size = family.files.reduce((sum, font) => sum + font.size, 0);
  if (size <= WHOLE_FAMILY_BYTES) return family.files;
  const usual = family.files.filter(({ face }) => face.width[0] <= 100 && face.width[1] >= 100);
  const files = usual.length > 0 ? usual : family.files;
  const wanted = new Set<FontWithFace>();
  for (const italic of [false, true]) {
    const side = files.filter(({ face }) => face.italic === italic);
    for (const weight of [400, 500, 600, 700]) {
      const font = fileFor(side, weight);
      if (font) wanted.add(font);
    }
  }
  return family.files.filter((font) => wanted.has(font));
}

/** A font as the web view takes it. */
export function faceDescriptors({ face }: FontWithFace): FontFaceDescriptors {
  const range = ([low, high]: [number, number], unit = "") => (low === high ? `${low}${unit}` : `${low}${unit} ${high}${unit}`);
  return {
    weight: range(face.weight),
    stretch: range(face.width, "%"),
    style: face.italic ? "italic" : "normal",
  };
}

// ---------------------------------------------------------------------------
// The open vault's fonts
// ---------------------------------------------------------------------------

export interface FontsShown {
  /** The vault they are of, or null while there is none. */
  vaultPath: string | null;
  families: FontFamily[];
  /** Files that cannot be used, and why. */
  problems: { file: string; problem: string }[];
}

const NONE: FontsShown = { vaultPath: null, families: [], problems: [] };

let shown = NONE;
/** The files `shown` was made from, to see when nothing has changed. */
let listed = "";
/** What the web view was given, by file and state of the file. Null while it is being read, or when it could not be. */
let given = new Map<string, FontFace | null>();
/** The fonts that settings and notes have asked for, in lower case. They stay asked for in the next vault. */
const wanted = new Set<string>();
/** The same for the CSS snippets that are switched on. These change with the vault. */
let wantedByStyles = new Set<string>();
const listeners = new Set<() => void>();
/** Counts the times the folder was asked for, so that a late answer for the last vault is dropped. */
let asked = 0;
/** Counts the changes of the list. What is being loaded for an older one is dropped. */
let turn = 0;

const keyOf = (font: FontFile) => `${font.file}|${font.size}|${font.modified}`;

function tell() {
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` when fonts were found, loaded or taken away, and when the settings name others. */
export function onFontsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For the settings, whose font lists change what is on the page without any font being loaded. */
export function fontListsChanged() {
  tell();
}

export function vaultFonts(): FontsShown {
  return shown;
}

export function noVaultFonts(): FontsShown {
  return NONE;
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

async function loadWanted() {
  const mine = turn;
  const { vaultPath } = shown;
  const read = window.electronAPI?.readVaultFont;
  if (!vaultPath || !read || typeof FontFace === "undefined") return;
  for (const family of shown.families) {
    const name = family.name.toLowerCase();
    if (!wanted.has(name) && !wantedByStyles.has(name)) continue;
    const ready: FontFace[] = [];
    // One file after the other: a font can be large, and is held several times while it is read.
    for (const font of filesToLoad(family)) {
      const key = keyOf(font);
      if (given.has(key)) continue;
      given.set(key, null);
      try {
        const face = new FontFace(family.name, bytesOf(await read(vaultPath, font.file)), faceDescriptors(font));
        await face.load();
        if (mine !== turn) return;
        given.set(key, face);
        ready.push(face);
      } catch (error) {
        if (mine !== turn) return;
        console.warn(`[fonts] ${font.file}:`, error);
        const problem = typeof error === "string" ? error : "The app could not load this font.";
        shown = { ...shown, problems: [...shown.problems, { file: font.file, problem }] };
        tell();
      }
    }
    // Together, so that a page never shows a family with half of its weights.
    if (ready.length > 0) {
      for (const face of ready) document.fonts.add(face);
      tell();
    }
  }
}

/** Asks for fonts by name, for the vault's among them to be loaded. */
export function wantFonts(names: string[]) {
  const before = wanted.size;
  for (const name of names) wanted.add(plainFontName(name).toLowerCase());
  if (wanted.size > before) void loadWanted();
}

/** The fonts that a style sheet names, in `font-family`, `font` or a variable such as `--text-font`. */
export function fontsInStyles(css: string): string[] {
  const names = new Set<string>();
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  for (const [, value] of text.matchAll(/(?:^|[\s;{])((?:font|font-family|--[\w-]+)\s*:[^;{}]*)/gi)) {
    // `font` has the size and more before the first name.
    const list = value.replace(/^font\s*:.*?[\d.]+(?:[a-z]+|%)(?:\s*\/\s*[\d.]+(?:[a-z]+|%)?)?\s/i, "").replace(/^[\w-]+\s*:/, "");
    for (const part of list.replace(/!\s*important/i, "").split(",")) {
      const name = plainFontName(/["']([^"']+)["']/.exec(part)?.[1] ?? part);
      if (name) names.add(name);
    }
  }
  return [...names];
}

/** Has the fonts loaded that the CSS snippets name. Takes the place of what earlier ones named. */
export function wantFontsOfStyles(css: string) {
  wantedByStyles = new Set(fontsInStyles(css).map((name) => name.toLowerCase()));
  void loadWanted();
}

/**
 * Reads what is in a vault's fonts folder, and loads what is asked for. Called
 * again for the same vault it takes up what has changed: a file that is still
 * the same stays loaded. `again` tries the files that could not be loaded once more.
 */
export async function readVaultFonts(vaultPath: string | null, again = false): Promise<void> {
  const mine = ++asked;
  let files: FontFile[] = [];
  try {
    if (vaultPath) files = (await window.electronAPI?.listVaultFonts?.(vaultPath)) ?? [];
  } catch (error) {
    console.warn("[fonts]", error);
  }
  if (mine !== asked) return;
  const same = vaultPath === shown.vaultPath;
  const state = files.map(keyOf).join("\n");
  if (same && state === listed && !again) return;
  listed = state;
  turn++;
  const families = fontFamilies(files);
  const there = new Set(same ? families.flatMap((family) => family.files.map(keyOf)) : []);
  const kept: typeof given = new Map();
  for (const [key, face] of given) {
    if (face && there.has(key)) {
      kept.set(key, face);
      // It may have been waiting for the rest of its family.
      document.fonts.add(face);
    } else if (face) {
      document.fonts.delete(face);
    }
  }
  given = kept;
  shown = {
    vaultPath,
    families,
    problems: files.flatMap(({ file, problem }) => (problem ? [{ file, problem }] : [])),
  };
  tell();
  await loadWanted();
}

/** The bytes of the vault's fonts among `names`, for a page that is not this one (a PDF). */
export async function fontsForPage(
  names: string[]
): Promise<{ family: string; bytes: Uint8Array<ArrayBuffer>; descriptors: FontFaceDescriptors }[]> {
  const { vaultPath, families } = shown;
  const read = window.electronAPI?.readVaultFont;
  if (!vaultPath || !read) return [];
  const asked = new Set(names.map((name) => plainFontName(name).toLowerCase()));
  const out = [];
  for (const family of families.filter((entry) => asked.has(entry.name.toLowerCase()))) {
    for (const font of filesToLoad(family)) {
      try {
        out.push({ family: family.name, bytes: bytesOf(await read(vaultPath, font.file)), descriptors: faceDescriptors(font) });
      } catch (error) {
        console.warn(`[fonts] ${font.file}:`, error);
      }
    }
  }
  return out;
}
