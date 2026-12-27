/**
 * `created` and `updated` properties the app fills in itself (issue 69),
 * when the "Fill in created and updated" setting is on.
 *
 * The second one was always `modified` up to 4.8.0. Now it is `updated`, the
 * name other Markdown tools and Noteriv's own importers use, or `modified`
 * where that is picked in the settings (issue 162).
 *
 * The values are a date and a time in the form the properties editor writes
 * for "Date and time", in the computer's own time zone: 2026-12-16T09:35.
 * The properties editor shows them as dates, and they sort as text.
 */

import { hasInvalidProperties, readProperties, setProperty } from "./properties";

export const CREATED_PROPERTY = "created";

/** The name of the property that holds when a note was last saved with changes. */
export type ModifiedProperty = "updated" | "modified";

/** The names to pick from in Settings, in the order shown. */
export const MODIFIED_PROPERTIES: ModifiedProperty[] = ["updated", "modified"];

/**
 * The name to use, given the saved settings. Where none was ever picked it is
 * `updated`, except for someone who has had the dates filled in since before
 * there was a choice: their notes, and what they built on them, say `modified`.
 */
export function modifiedPropertyOf(saved: { modifiedProperty?: unknown; dateProperties?: unknown }): ModifiedProperty {
  if (saved.modifiedProperty === "updated" || saved.modifiedProperty === "modified") return saved.modifiedProperty;
  return saved.dateProperties === true ? "modified" : "updated";
}

/** What saves set: the name of the property, or null while the dates are not filled in. */
export function dateStampOf(settings: { dateProperties: boolean; modifiedProperty: ModifiedProperty }): ModifiedProperty | null {
  return settings.dateProperties ? settings.modifiedProperty : null;
}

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
 * The property to set in this note. A note that says `modified` and not
 * `updated` keeps its own name, so it never has one date that is right beside
 * one that is out of date. The other way round `updated` is left alone, as it
 * was while `modified` was the only name.
 */
function nameIn(content: string, name: ModifiedProperty): ModifiedProperty {
  return name === "updated" && !has(content, "updated") && has(content, "modified") ? "modified" : name;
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
 * A new note's text with `created` and `name` set to `when`. A value the
 * note already has (from a template, say) is kept, and a note whose
 * properties cannot be read is left as it is.
 */
export function withCreatedProperties(content: string, when: Date, name: ModifiedProperty): string {
  return orAsItIs(content, () => {
    if (hasInvalidProperties(content)) return content;
    const time = propertyTime(when);
    let next = content;
    if (!has(next, CREATED_PROPERTY)) next = setProperty(next, CREATED_PROPERTY, time);
    const modified = nameIn(next, name);
    if (!has(next, modified)) next = setProperty(next, modified, time);
    return next;
  });
}

/**
 * The note's text with the date it was last changed, `name`, set to `when`
 * (see `nameIn` for a note that already has one). Unchanged when it already
 * says that minute, or when the note's properties cannot be read: those are
 * never rewritten.
 */
export function withModifiedProperty(content: string, when: Date, name: ModifiedProperty): string {
  return orAsItIs(content, () => {
    if (hasInvalidProperties(content)) return content;
    const time = propertyTime(when);
    const modified = nameIn(content, name);
    const current = readProperties(content).find((p) => p.key === modified);
    if (current && current.value === time) return content;
    return setProperty(content, modified, time);
  });
}
