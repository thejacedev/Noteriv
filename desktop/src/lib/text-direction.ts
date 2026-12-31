/**
 * The direction a note's text runs in (issue 145): what its `direction`
 * property says, `rtl` or `ltr`, and otherwise the "Text direction" setting.
 *
 * Settings are applied to the whole window at once (`applySettings`), so the
 * setting is kept here for everything that shows a note.
 */
import { splitFrontmatter } from "./frontmatter-block";

export type TextDirection = "ltr" | "rtl";

export const DIRECTION_PROPERTY = "direction";

const PROPERTY_LINE = /^(["']?)direction\1[ \t]*:[ \t]+(["']?)([Rr][Tt][Ll]|[Ll][Tt][Rr])\2[ \t]*(?:#.*)?\r?$/m;

/** The direction the YAML at the top of a note asks for, or null when it does not. */
export function directionInYaml(yaml: string): TextDirection | null {
  return (PROPERTY_LINE.exec(yaml)?.[3].toLowerCase() as TextDirection | undefined) ?? null;
}

/** The direction to use for a stored value: what is not `rtl` reads as left to right. */
export function textDirectionOf(value: unknown): TextDirection {
  return value === "rtl" ? "rtl" : "ltr";
}

let current: TextDirection = "ltr";
const listeners = new Set<() => void>();

export function defaultDirection(): TextDirection {
  return current;
}

/** Sets the direction of every note in the window that does not have its own. */
export function setDefaultDirection(value: unknown) {
  const next = textDirectionOf(value);
  if (next === current) return;
  current = next;
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` whenever the setting changes. Returns the call that stops it. */
export function onDefaultDirectionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The direction a note says itself, or null. */
export function ownDirection(content: string): TextDirection | null {
  const yaml = splitFrontmatter(content)?.yaml;
  return yaml ? directionInYaml(yaml) : null;
}

/** The direction a note is shown in. */
export function noteDirection(content: string, fallback: TextDirection = current): TextDirection {
  return ownDirection(content) ?? fallback;
}

/** Hebrew, Arabic, Persian, Urdu, Syriac, Thaana, N'Ko, Adlam and the like. */
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Whether a note has anything to do with its direction: then the status bar offers to change it. */
export function directionMatters(content: string, fallback: TextDirection = current): boolean {
  return fallback === "rtl" || RTL_LETTER.test(content) || ownDirection(content) !== null;
}

/**
 * The lines of a note that run left to right in every note, as pairs of line
 * numbers counted from 1: its YAML, code in fences and math in `$$`. A fence
 * that is not closed is only its own line, or typing one would turn the rest
 * of the note around.
 */
export function leftToRightLines(lines: Iterable<string>): [from: number, to: number][] {
  const found: [number, number][] = [];
  let open: { from: number; closes: (line: string) => boolean } | null = null;
  let n = 0;
  for (const line of lines) {
    n++;
    if (open) {
      if (open.closes(line)) {
        found[found.length - 1] = [open.from, n];
        open = null;
      }
      continue;
    }
    if (n === 1 && line === "---") {
      open = { from: 1, closes: (text) => text === "---" || text === "..." };
    } else {
      const fence = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})([^`]*)$/.exec(line);
      if (fence) {
        const [mark, length] = [fence[1][0], fence[1].length];
        open = {
          from: n,
          closes: (text) => {
            const end = text.replace(/^[\s>]*/, "").trimEnd();
            return end.length >= length && [...end].every((c) => c === mark);
          },
        };
      } else if (/^\s*\$\$/.test(line)) {
        if (/^\s*\$\$.*\S.*\$\$\s*$/.test(line)) {
          found.push([n, n]);
          continue;
        }
        open = { from: n, closes: (text) => /\$\$\s*$/.test(text) };
      }
    }
    if (open) found.push([n, n]);
  }
  return found;
}

/** Pieces of a line that run left to right in every note: inline code, inline math and web addresses. */
export function leftToRightPieces(line: string): [from: number, to: number][] {
  return [...line.matchAll(/(`+)(?!`).+?(?<!`)\1(?!`)|\$(?!\s)[^$]+(?<!\s)\$|\bhttps?:\/\/[^\s<>()[\]]+(?:\([^\s()]*\)[^\s<>()[\]]*)*/g)].map(
    (match) => [match.index, match.index + match[0].length]
  );
}
