/**
 * What an HTML file in the vault says about itself: its `<title>`, for the
 * file list (issue 128), and its `<meta name="…" content="…">` tags, shown as
 * its properties (issue 129).
 *
 * Both are only read. They come from a file that is not trusted, so they are
 * shown as plain text and nothing else.
 */
import { inferType, type PropertyType } from "./properties";
import { titleKey } from "./note-titles";

export interface HtmlProperty {
  name: string;
  value: string;
}

export interface HtmlHead {
  title: string | null;
  properties: HtmlProperty[];
}

/** The part of a parsed page this module looks at. */
type Page = { title: string; querySelectorAll: (selector: string) => Iterable<Pick<Element, "getAttribute">> };

/** Nothing sensible has a longer head, and the panel reads it again at every change. */
const MAX_HEAD = 64 * 1024;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function headOf(page: Page): HtmlHead {
  const properties: HtmlProperty[] = [];
  for (const meta of page.querySelectorAll("head meta[name]")) {
    const name = oneLine(meta.getAttribute("name") ?? "");
    const value = meta.getAttribute("content");
    if (name && value !== null) properties.push({ name, value: oneLine(value) });
  }
  return { title: oneLine(page.title) || null, properties };
}

export function readHtmlHead(source: string): HtmlHead {
  return headOf(new DOMParser().parseFromString(source.slice(0, MAX_HEAD), "text/html"));
}

/** A value as the panel shows it: a date in the reader's own way of writing dates, the rest as written. */
export function shownValue(value: string, locale?: string): { type: PropertyType; text: string } {
  const type = inferType(value);
  if (type !== "date" && type !== "datetime") return { type: "text", text: value };
  // A date without a time is that day everywhere, not midnight in London.
  const date = new Date(type === "date" ? `${value}T00:00` : value);
  if (Number.isNaN(date.getTime())) return { type: "text", text: value };
  const text = type === "date"
    ? date.toLocaleDateString(locale)
    : date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  return { type, text };
}

/** The title of every HTML file in the vault that has one, by `titleKey` of its path. */
export async function loadHtmlTitles(vaultPath: string): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const files = (await window.electronAPI?.htmlHeads?.(vaultPath)) ?? [];
  for (const { filePath, head } of files) {
    const { title } = readHtmlHead(head);
    if (title) titles.set(titleKey(filePath), title);
  }
  return titles;
}
