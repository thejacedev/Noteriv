/**
 * A note's icon (issue 111): the emoji in its `icon` property, shown beside
 * its name in the file list, on its tab and above the note, when the "Show
 * note icons" setting is on.
 */

import { titleKey } from "./note-titles";

/** The property a note keeps its icon in, as Obsidian's icon plugins write it. */
export const ICON_PROPERTY = "icon";

/**
 * One emoji at the start of a text: a flag, a keycap (1️⃣), or a picture with
 * its skin tone and the ones joined to it (🏳️‍🌈, 👩‍💻). Written out instead of
 * asking `Intl.Segmenter`, which older web views do not have. A digit alone
 * counts as an emoji to Unicode; it is not one here.
 */
const ONE_EMOJI =
  /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/u;

/**
 * The emoji an `icon` property holds, or null. Other plugins keep the name of
 * a drawn icon there ("LiHome") or a picture's address: neither is shown.
 */
export function noteIcon(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return ONE_EMOJI.exec(value.trim())?.[0] ?? null;
}

/** Every note that has an icon, by `titleKey` of its path. */
export function noteIconMap(notes: { filePath: string; properties: Record<string, unknown> }[]): Map<string, string> {
  const icons = new Map<string, string>();
  for (const note of notes) {
    const icon = noteIcon(note.properties[ICON_PROPERTY]);
    if (icon) icons.set(titleKey(note.filePath), icon);
  }
  return icons;
}
