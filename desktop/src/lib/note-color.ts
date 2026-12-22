/**
 * A note's colour (issue 116): the one in its `color` property, which its
 * name has in the file list, on its tab and above the note, when the "Show
 * note colors" setting is on.
 */

import { splitFrontmatter } from "./frontmatter-block";
import { titleKey } from "./note-titles";

/** The property a note keeps its colour in. */
export const COLOR_PROPERTY = "color";

/** #rgb and #rrggbb, each with or without a value for how see-through it is. Nothing else reaches the page's styles. */
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * To YAML a `#` after a space starts a comment, so `color: #459d39` has no
 * value. It is the way everyone writes it, though, so it is read from the
 * line itself.
 */
const UNQUOTED = /^color[ \t]*:[ \t]+(#[0-9a-f]+)[ \t]*(?:#.*)?\r?$/im;

/** The colour in a `color: #459d39` line, as it is written, or null when there is none. */
export function unquotedColor(yaml: string): string | null {
  const written = UNQUOTED.exec(yaml)?.[1];
  return written && HEX.test(written) ? written : null;
}

/**
 * The comment YAML makes of an unquoted colour, without the colour: what is
 * left once the property has a real value. A comment that is no colour is
 * given back as it is.
 */
export function commentWithoutColor(comment: string): string | undefined {
  const [written] = /^[0-9a-f]+(?=\s|$)/i.exec(comment) ?? [];
  if (!written || !HEX.test(`#${written}`)) return comment;
  return comment.slice(written.length).replace(/^\s*#?/, "") || undefined;
}

/** The colour a `color` property holds, or null. `yaml` is the text the property was read from. */
export function noteColor(value: unknown, yaml: string | null | undefined): string | null {
  const written = typeof value === "string" ? value.trim() : value == null && yaml ? unquotedColor(yaml) : null;
  return written && HEX.test(written) ? written.toLowerCase() : null;
}

/** The same for a note's whole text, whose properties are `properties`. */
export function noteColorIn(content: string, properties: { key: string; value: unknown }[]): string | null {
  const property = properties.find((p) => p.key === COLOR_PROPERTY);
  return property ? noteColor(property.value, splitFrontmatter(content)?.yaml) : null;
}

/** Every note that has a colour, by `titleKey` of its path. */
export function noteColorMap(
  notes: { filePath: string; frontmatter: string | null; properties: Record<string, unknown> }[]
): Map<string, string> {
  const colors = new Map<string, string>();
  for (const note of notes) {
    if (!Object.hasOwn(note.properties, COLOR_PROPERTY)) continue;
    const color = noteColor(note.properties[COLOR_PROPERTY], note.frontmatter);
    if (color) colors.set(titleKey(note.filePath), color);
  }
  return colors;
}
