/**
 * `created` and `modified` properties the app fills in itself (issue 69),
 * when the "Fill in created and modified" setting is on.
 *
 * The values are a date and a time in the form the properties editor writes
 * for "Date and time", in the computer's own time zone: 2026-12-16T09:35.
 * The properties editor shows them as dates, and they sort as text.
 */

import { hasInvalidProperties, readProperties, setProperty } from "./properties";

export const CREATED_PROPERTY = "created";
export const MODIFIED_PROPERTY = "modified";

const pad = (n: number) => String(n).padStart(2, "0");

/** A moment as a property value: date and time to the minute, local time. */
export function propertyTime(when: Date): string {
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`;
}

/** Whether the file is a note the properties belong in: Markdown, not a board or another kind of file. */
export function takesDateProperties(filePath: string): boolean {
  return /\.(md|markdown)$/i.test(filePath) && !/\.board\.md$/i.test(filePath);
}

function has(content: string, key: string): boolean {
  return readProperties(content).some((p) => p.key === key);
}

/**
 * The stamp runs inside every save. Should it ever fail, the note is saved
 * as it is rather than not at all.
 */
function orAsItIs(content: string, stamp: () => string): string {
  try {
    return stamp();
  } catch {
    return content;
  }
}

/**
 * A new note's text with `created` and `modified` set to `when`. A value the
 * note already has (from a template, say) is kept, and a note whose
 * properties cannot be read is left as it is.
 */
export function withCreatedProperties(content: string, when: Date): string {
  return orAsItIs(content, () => {
    if (hasInvalidProperties(content)) return content;
    const time = propertyTime(when);
    let next = content;
    if (!has(next, CREATED_PROPERTY)) next = setProperty(next, CREATED_PROPERTY, time);
    if (!has(next, MODIFIED_PROPERTY)) next = setProperty(next, MODIFIED_PROPERTY, time);
    return next;
  });
}

/**
 * The note's text with `modified` set to `when`. Unchanged when it already
 * says that minute, or when the note's properties cannot be read: those are
 * never rewritten.
 */
export function withModifiedProperty(content: string, when: Date): string {
  return orAsItIs(content, () => {
    if (hasInvalidProperties(content)) return content;
    const time = propertyTime(when);
    const current = readProperties(content).find((p) => p.key === MODIFIED_PROPERTY);
    if (current && current.value === time) return content;
    return setProperty(content, MODIFIED_PROPERTY, time);
  });
}
