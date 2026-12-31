/**
 * Simple markdown-to-HTML converter.
 * Supports: headings, bold, italic, code (inline + blocks), links, images,
 * lists (ordered + unordered), blockquotes, horizontal rules, tables, task lists,
 * [TOC] placeholder, dataview code blocks, and excalidraw embeds.
 */

import { renderTocHTML } from "@/lib/toc-utils";
import { stripComments } from "./comments";
import { parseListLine, type ListLine } from "./list-line";
import { playerKind } from "./media-files";
import { withImageDataAside } from "./embedded-images";
import { highlightsToHtml } from "./highlight-colors";
import { extraMarksToHtml } from "./extra-marks";
import { linkPattern, shownLinkText } from "./link-text";
import { opensTable, splitCells } from "./table-row";

/**
 * Convert a markdown string to HTML.
 */
export function markdownToHTML(source: string): string {
  return withImageDataAside(source, toHTML);
}

function toHTML(source: string): string {
  // Comments are for the writer: they do not reach a published page or a PDF.
  const md = stripComments(source);
  const lines = md.split("\n");
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // [TOC] placeholder
    if (line.trim() === "[TOC]") {
      html.push(renderTocHTML(md));
      i++;
      continue;
    }

    // Fenced code blocks (``` or ~~~)
    if (line.match(/^```/) || line.match(/^~~~/)) {
      const fence = line.match(/^(`{3,}|~{3,})/)?.[1] || "```";
      const lang = line.slice(fence.length).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith(fence)) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      i++; // skip closing fence

      // Dataview code blocks — render as a placeholder div
      if (lang === "dataview") {
        const queryText = codeLines.map(l => l.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')).join("\n");
        html.push(`<div class="dataview-block" data-query="${escapeHtml(queryText)}"></div>`);
        continue;
      }

      const langAttr = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      html.push(`<pre><code${langAttr}>${codeLines.join("\n")}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (line.match(/^(\*{3,}|-{3,}|_{3,})\s*$/)) {
      html.push("<hr>");
      i++;
      continue;
    }

    // Headings
    // A heading with nothing behind its #s is still a heading, an empty one.
    const headingMatch = line.match(/^(#{1,6})\s+(.*)/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = inlineFormat(headingMatch[2]);
      html.push(`<h${level}>${text}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (line.match(/^>\s?/)) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].match(/^>\s?/)) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      html.push(`<blockquote><p>${inlineFormat(quoteLines.join("\n"))}</p></blockquote>`);
      continue;
    }

    // Table
    if (opensTable(line, lines[i + 1])) {
      const tableHtml = parseTable(lines, i);
      if (tableHtml) {
        html.push(tableHtml.html);
        i = tableHtml.endIndex;
        continue;
      }
    }

    // Lists: bullets, numbers and tasks, nested by how far each line is indented
    if (parseListLine(line)) {
      const result = parseList(lines, i);
      html.push(result.html);
      i = result.endIndex;
      continue;
    }

    // Empty line
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Paragraph — collect consecutive non-empty, non-special lines
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].match(/^#{1,6}\s/) &&
      !lines[i].match(/^>\s?/) &&
      !lines[i].match(/^```/) &&
      !lines[i].match(/^~~~/) &&
      !lines[i].match(/^(\*{3,}|-{3,}|_{3,})\s*$/) &&
      !lines[i].match(/^(\s*)([-*+])\s/) &&
      !lines[i].match(/^(\s*)\d+\.\s/)
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    // Every turn has to take at least one line. A line that looks like the
    // start of a block, so that no paragraph may hold it, and that no block
    // above took, would otherwise be looked at again for ever.
    if (paraLines.length === 0) {
      paraLines.push(lines[i]);
      i++;
    }
    html.push(`<p>${inlineFormat(paraLines.join("\n"))}</p>`);
  }

  return html.join("\n");
}

/**
 * Apply inline formatting: bold, italic, strikethrough, code, links, images.
 */
function inlineFormat(text: string): string {
  let result = escapeHtml(text);

  // Inline code (must come first to prevent inner formatting)
  result = result.replace(/`([^`]+)`/g, "<code>$1</code>");

  // Inline footnotes: ^[text written in place]
  result = result.replace(/\^\[([^\]\n]+)\]/g, '<sup class="footnote-inline">[$1]</sup>');

  // Drawing embeds: ![[filename.drawing]]
  result = result.replace(
    /!\[\[([^\]]+\.drawing)\]\]/g,
    '<div class="drawing-embed" data-file="$1" style="background:#313244;border:1px solid #45475a;border-radius:8px;padding:12px;margin:4px 0;text-align:center;color:#a6adc8;font-size:12px;cursor:pointer" title="Click to open drawing">&#x1f4dd; $1</div>'
  );

  // Images: ![alt](url). Sound and video written the same way get a player.
  result = result.replace(
    /!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+?)\)/g,
    (_all, alt: string, url: string) => mediaElement(url, alt) ?? `<img src="${url}" alt="${alt}">`
  );

  // Links: [text](url)
  result = result.replace(
    linkPattern(),
    (_all, shown: string, url: string) => `<a href="${url}">${shownLinkText(shown)}</a>`
  );

  // Bold + italic: ***text*** or ___text___
  result = result.replace(/\*{3}(.+?)\*{3}/g, "<strong><em>$1</em></strong>");
  result = result.replace(/_{3}(.+?)_{3}/g, "<strong><em>$1</em></strong>");

  // Bold: **text** or __text__
  result = result.replace(/\*{2}(.+?)\*{2}/g, "<strong>$1</strong>");
  result = result.replace(/_{2}(.+?)_{2}/g, "<strong>$1</strong>");

  // Italic: *text* or _text_
  result = result.replace(/\*(.+?)\*/g, "<em>$1</em>");
  result = result.replace(/(?<!\w)_(.+?)_(?!\w)/g, "<em>$1</em>");

  // Strikethrough: ~~text~~
  result = result.replace(/~~(.+?)~~/g, "<del>$1</del>");

  // Highlights: ==text==, ==🔴text== in a color
  result = highlightsToHtml(result);

  // Underline and spoilers, ++text++ and ||text||, when they are turned on
  result = extraMarksToHtml(result);

  // Autolink bare URLs and emails. Runs after [text](url)/images, whose tags
  // and text it skips.
  result = autolink(result);

  // Line breaks
  result = result.replace(/\n/g, "<br>");

  return result;
}

/**
 * Trim trailing sentence punctuation from a matched URL, keeping balanced
 * parentheses that are part of the URL (e.g. /Foo_(bar)).
 */
function trimUrlEnd(url: string): string {
  let end = url.length;
  while (end > 0) {
    const ch = url[end - 1];
    if (".,;:!?\"'".includes(ch)) {
      end--;
      continue;
    }
    if (ch === ")") {
      const slice = url.slice(0, end);
      const opens = (slice.match(/\(/g) || []).length;
      const closes = (slice.match(/\)/g) || []).length;
      if (closes > opens) {
        end--;
        continue;
      }
    }
    break;
  }
  return url.slice(0, end);
}

/**
 * Wrap bare http(s) URLs and email addresses in anchor tags, also where one
 * is all there is in a highlight or in bold text. What is in a tag, in a
 * link already or in code is left alone.
 */
function autolink(html: string): string {
  let shut = 0;
  return html
    .split(/(<[^>]*>)/)
    .map((part, i) => {
      if (i % 2 === 0) return shut === 0 ? linkAddresses(part) : part;
      if (/^<(?:a|code)[\s>]/i.test(part)) shut++;
      else if (/^<\/(?:a|code)>/i.test(part)) shut--;
      return part;
    })
    .join("");
}

function linkAddresses(text: string): string {
  const out = text.replace(/(?<!["'])\bhttps?:\/\/[^\s<>"'`]+/g, (m) => {
    const url = trimUrlEnd(m);
    return `<a href="${url}">${url}</a>${m.slice(url.length)}`;
  });
  return out.replace(
    /(?<![\w.@:/="'>])[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    (m) => `<a href="mailto:${m}">${m}</a>`
  );
}

/**
 * Escape HTML special characters.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A list being put together: its items, and for each item the lists inside it. */
interface ListNode {
  ordered: boolean;
  /** How far the list's lines are indented, in columns. */
  columns: number;
  items: { html: string; lists: ListNode[] }[];
}

/**
 * Parse a run of list lines: bullets, numbers and tasks, nested by how far
 * each line is indented. A line indented two columns or more past the list
 * it follows starts a list inside that list's last item, so lists indented
 * with tabs, with two spaces or with four all nest.
 *
 * `start` must be a list line; at least that line is consumed.
 */
function parseList(
  lines: string[],
  start: number
): { html: string; endIndex: number } {
  const roots: ListNode[] = [];
  // The lists the current line is inside, outermost first.
  const open: ListNode[] = [];
  let i = start;

  for (; i < lines.length; i++) {
    const item = parseListLine(lines[i]);
    if (!item) break;
    const ordered = item.kind === "ordered";

    // A line indented less than a list ends that list. The outermost list
    // stays: a line further left than its first one still belongs to it.
    while (open.length > 1 && item.columns < open[open.length - 1].columns) open.pop();
    let list: ListNode | undefined = open[open.length - 1];
    if (list && item.columns < list.columns) list.columns = item.columns;

    if (list && item.columns > list.columns + 1) {
      const inner: ListNode = { ordered, columns: item.columns, items: [] };
      list.items[list.items.length - 1].lists.push(inner);
      open.push(inner);
      list = inner;
    } else if (!list || list.ordered !== ordered) {
      // The first line, or bullets after numbers: a new list beside the last one.
      const next: ListNode = { ordered, columns: item.columns, items: [] };
      open.pop();
      const parent = open[open.length - 1];
      if (parent) parent.items[parent.items.length - 1].lists.push(next);
      else roots.push(next);
      open.push(next);
      list = next;
    }
    list.items.push({ html: listItemHTML(item), lists: [] });
  }

  return { html: roots.map(listHTML).join("\n"), endIndex: i };
}

function listHTML(list: ListNode): string {
  const tag = list.ordered ? "ol" : "ul";
  const items = list.items.map((item) =>
    item.lists.length === 0
      ? `<li>${item.html}</li>`
      : `<li>${item.html}\n${item.lists.map(listHTML).join("\n")}\n</li>`
  );
  return `<${tag}>\n${items.join("\n")}\n</${tag}>`;
}

/** The inside of one item: its box when it is a task, and its text, as a heading when it is written as one. */
function listItemHTML(item: ListLine): string {
  let text = item.text;
  let checked = item.task ? item.task.checked : null;
  // A box with no space behind it, or with nothing behind it, is still a task here.
  if (checked === null && item.kind === "bullet" && !item.heading) {
    const box = text.match(/^\[([ xX])\]\s*(.*)/);
    if (box) {
      checked = box[1] !== " ";
      text = box[2];
    }
  }
  const body = item.heading
    ? `<h${item.heading.level}>${inlineFormat(text)}</h${item.heading.level}>`
    : inlineFormat(text);
  return checked === null ? body : `<input type="checkbox" ${checked ? "checked" : ""} disabled> ${body}`;
}

/**
 * Parse a markdown table.
 */
function parseTable(
  lines: string[],
  start: number
): { html: string; endIndex: number } | null {
  // Header row
  const headerLine = lines[start];
  const headers = parseTableRow(headerLine);
  if (headers.length === 0) return null;

  // Separator row
  const sepLine = lines[start + 1];
  if (!sepLine.match(/^\|?\s*[-:]+[-|:\s]*$/)) return null;

  // Parse alignment from separator
  const sepCells = sepLine
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

  const alignments = sepCells.map((cell) => {
    if (cell.startsWith(":") && cell.endsWith(":")) return "center";
    if (cell.endsWith(":")) return "right";
    return "left";
  });

  // Build header
  const thCells = headers
    .map((h, idx) => {
      const align = alignments[idx] || "left";
      return `<th style="text-align:${align}">${inlineFormat(h)}</th>`;
    })
    .join("");

  // Body rows
  const bodyRows: string[] = [];
  let i = start + 2;
  while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
    const cells = parseTableRow(lines[i]);
    const tdCells = cells
      .map((c, idx) => {
        const align = alignments[idx] || "left";
        return `<td style="text-align:${align}">${inlineFormat(c)}</td>`;
      })
      .join("");
    bodyRows.push(`<tr>${tdCells}</tr>`);
    i++;
  }

  const html = `<table>\n<thead><tr>${thCells}</tr></thead>\n<tbody>\n${bodyRows.join("\n")}\n</tbody>\n</table>`;
  return { html, endIndex: i };
}

/**
 * Parse a single table row into cell contents.
 */
function parseTableRow(line: string): string[] {
  return splitCells(line.replace(/^\|/, "").replace(/(?<!\\)\|$/, ""));
}

/**
 * A player for a sound or video file, or null for any other file. `url` and
 * `label` are HTML already. The attributes come in this order everywhere:
 * the app looks for them to load a file of the vault into the player.
 */
export function mediaElement(url: string, label: string): string | null {
  const kind = playerKind(url.replace(/[?#].*$/, ""));
  return kind ? `<${kind} controls preload="metadata" src="${url}" title="${label}"></${kind}>` : null;
}

/** Finds the players `mediaElement` writes: the kind, the address and the label. */
export const MEDIA_ELEMENT = /<(video|audio) controls preload="metadata" src="([^"]*)" title="([^"]*)"><\/\1>/g;

/**
 * For paper, which cannot play: a recording or a video is named where it
 * stands, not drawn as an empty player.
 */
export function mediaForPrint(html: string): string {
  return html.replace(
    MEDIA_ELEMENT,
    (_all, _kind: string, src: string, label: string) =>
      `<span class="wikilink">${label || src.replace(/[?#].*$/, "").split("/").pop() || src}</span>`
  );
}

/**
 * For an export. The converter leaves `[[wiki links]]` as they are written,
 * because inside the app they are turned into links the app can open. A
 * page that leaves the app has nothing to open them with: there a link
 * becomes its text, an embedded picture becomes a picture and an embedded
 * recording or video a player. Code is left alone.
 */
export function wikiLinksForExport(html: string): string {
  const attr = (text: string) => text.replace(/"/g, "&quot;");
  return html
    .split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/(!?)\[\[([^\]|<>]+)(?:\|([^\]<>]+))?\]\]/g, (_all, bang: string, target: string, alias?: string) => {
            const hash = target.indexOf("#");
            const file = (hash >= 0 ? target.slice(0, hash) : target).trim();
            const part = hash >= 0 ? target.slice(hash + 1).replace(/^\^/, "").trim() : "";
            const name = (file.split("/").pop() || file).replace(/\.(md|markdown)$/i, "");
            if (bang && /\.(png|jpe?g|gif|svg|webp|bmp|avif)$/i.test(file)) {
              return `<img src="${attr(file)}" alt="${attr(name)}">`;
            }
            const player = bang ? mediaElement(attr(file), attr(name)) : null;
            if (player) return player;
            // After a picture the part behind the bar is a size, not a name.
            const shown = alias && !(bang && /^\d+(x\d+)?$/.test(alias.trim())) ? alias.trim() : "";
            const label = shown || (name && part ? `${name} › ${part}` : name || part);
            return `<span class="wikilink">${label}</span>`;
          })
    )
    .join("");
}
