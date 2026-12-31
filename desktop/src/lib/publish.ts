/**
 * Note Publish / Share — export a note as a standalone HTML page
 * using the user's current theme colors.
 */

import { markdownToHTML, wikiLinksForExport } from "./markdown-to-html";
import { spoilersForPage } from "./extra-marks";
import { withoutProperties } from "./properties";
import { noteDirection } from "./text-direction";
import { noteFontList } from "./note-font";
import { highlightPalette } from "./theme-utils";

/** Read the current theme's CSS variables from the document */
function getCurrentThemeColors(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  const names = [
    "bg-primary", "bg-secondary", "bg-tertiary", "border",
    "text-primary", "text-secondary", "text-muted",
    "accent", "green", "red", "yellow", "blue", "mauve", "peach", "teal", "pink",
  ];
  for (const name of names) {
    const val = style.getPropertyValue(`--${name}`).trim();
    if (val) vars[name] = val;
  }
  return vars;
}

/** What the page draws with lines where the theme has two colors and no tints (see isTwoColor). */
const TWO_COLOR_STYLES = `
  a { text-decoration: underline; }
  mark { background: var(--text); color: var(--bg); }
  mark :is(a, strong, em, del, code) { color: inherit; background: none; }
  mark[class*="md-highlight-"] { background: none; color: inherit; border: 0 solid var(--text); }
  mark.md-highlight-red { border-width: 2px; }
  mark.md-highlight-orange { border: 2px dashed var(--text); }
  mark.md-highlight-yellow { border-width: 1px; }
  mark.md-highlight-green { border: 2px dotted var(--text); }
  mark.md-highlight-blue { border-bottom-width: 3px; }
  mark.md-highlight-purple { border-bottom: 3px double var(--text); }
  mark.md-highlight-brown { border-bottom: 3px dotted var(--text); }
  mark.md-highlight-black { background: #000; color: #fff; border-width: 1px; box-shadow: none; }
  mark.md-highlight-white { background: #fff; color: #000; border-width: 1px; box-shadow: none; }
  .md-spoiler { background: var(--text); }
  .md-spoiler:focus, .md-spoiler:focus-within { background: none; outline: 1px dashed var(--text); }
  code { border: 1px solid var(--text); }
  pre code, mark code { border: none; }
  td { border-bottom-color: var(--text); }
  li input[type="checkbox"] {
    appearance: none; -webkit-appearance: none; width: 13px; height: 13px; opacity: 1;
    border: 1px solid var(--text); border-radius: 2px; vertical-align: -2px;
  }
  li input[type="checkbox"]:checked { background: var(--text); box-shadow: inset 0 0 0 2px var(--bg); }
`;

/** Generate a complete standalone HTML page from markdown content using current theme */
export function generatePublishHTML(markdown: string, title: string): string {
  const body = spoilersForPage(wikiLinksForExport(markdownToHTML(withoutProperties(markdown))));
  const dir = noteDirection(markdown);
  // By name only: the page is one file, and whether a font may be passed on is up to its license.
  const font = noteFontList(markdown, "'JetBrains Mono', 'Fira Code', monospace");
  const c = getCurrentThemeColors();

  const bg = c["bg-primary"] || "#1e1e2e";
  const surface = c["bg-secondary"] || "#313244";
  const overlay = c["bg-tertiary"] || "#45475a";
  const border = c["border"] || "#45475a";
  const text = c["text-primary"] || "#cdd6f4";
  const subtext = c["text-secondary"] || "#a6adc8";
  const muted = c["text-muted"] || "#585b70";
  const blue = c["blue"] || c["accent"] || "#89b4fa";
  const green = c["green"] || "#a6e3a1";
  const red = c["red"] || "#f38ba8";
  const yellow = c["yellow"] || "#f9e2af";
  const mauve = c["mauve"] || "#cba6f7";
  const peach = c["peach"] || "#fab387";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: ${bg};
    --surface: ${surface};
    --overlay: ${overlay};
    --border: ${border};
    --text: ${text};
    --subtext: ${subtext};
    --muted: ${muted};
    --blue: ${blue};
    --green: ${green};
    --red: ${red};
    --yellow: ${yellow};
    --mauve: ${mauve};
    --peach: ${peach};
    ${Object.entries(highlightPalette(bg, text)).map(([id, color]) => `--hl-${id}: ${color};`).join(" ")}
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: ${font ? `${font}, ` : ""}'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.7;
    max-width: 760px;
    margin: 0 auto;
    padding: 48px 24px;
    font-size: 15px;
  }
  h1 { font-size: 2em; margin: 1.2em 0 0.6em; color: var(--text); font-weight: 700; }
  h2 { font-size: 1.5em; margin: 1.1em 0 0.5em; color: var(--text); font-weight: 600; border-bottom: 1px solid var(--border); padding-bottom: 4px; }
  h3 { font-size: 1.25em; margin: 1em 0 0.4em; color: var(--text); font-weight: 600; }
  h4, h5, h6 { font-size: 1.1em; margin: 0.8em 0 0.3em; color: var(--subtext); font-weight: 600; }
  p { margin: 0.6em 0; }
  a { color: var(--blue); text-decoration: none; }
  a:hover { text-decoration: underline; }
  strong { color: var(--text); font-weight: 600; }
  em { font-style: italic; }
  del { color: var(--muted); }
  mark { background: color-mix(in srgb, var(--hl-yellow) 30%, transparent); color: inherit; padding: 0.05em 0.15em; border-radius: 3px; }
  mark.md-highlight-red { background: color-mix(in srgb, var(--hl-red) 30%, transparent); }
  mark.md-highlight-orange { background: color-mix(in srgb, var(--hl-orange) 30%, transparent); }
  mark.md-highlight-green { background: color-mix(in srgb, var(--hl-green) 30%, transparent); }
  mark.md-highlight-blue { background: color-mix(in srgb, var(--hl-blue) 30%, transparent); }
  mark.md-highlight-purple { background: color-mix(in srgb, var(--hl-purple) 30%, transparent); }
  mark.md-highlight-brown { background: color-mix(in srgb, var(--hl-brown) 30%, transparent); }
  mark.md-highlight-black { background: color-mix(in srgb, #000 22%, transparent); }
  mark.md-highlight-white { background: color-mix(in srgb, #fff 22%, transparent); }
  mark.md-highlight-black, mark.md-highlight-white { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 40%, transparent); }
  /* The page has no script: a spoiler is shown for as long as it has the focus. */
  .md-spoiler { background: var(--overlay); border-radius: 4px; padding: 0 3px; cursor: pointer; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  .md-spoiler:not(:focus):not(:focus-within) .md-spoiler-text { opacity: 0; pointer-events: none; }
  .md-spoiler:focus, .md-spoiler:focus-within { background: var(--surface); cursor: auto; outline: none; }
  .md-spoiler:focus-visible { outline: 2px solid var(--blue); }
  code {
    background: var(--surface);
    padding: 2px 6px;
    border-radius: 4px;
    font-family: 'JetBrains Mono', 'Fira Code', monospace;
    font-size: 0.9em;
  }
  pre {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 16px;
    overflow-x: auto;
    margin: 12px 0;
  }
  pre code { background: none; padding: 0; font-size: 13px; }
  pre, code, kbd { direction: ltr; unicode-bidi: isolate; }
  pre { text-align: left; }
  blockquote {
    border-inline-start: 3px solid var(--blue);
    padding: 4px 16px;
    margin: 12px 0;
    color: var(--subtext);
    background: var(--surface);
    border-radius: 0 6px 6px 0;
  }
  ul, ol { padding-inline-start: 24px; margin: 8px 0; }
  li { margin: 4px 0; }
  li > ul, li > ol { margin: 4px 0 0; }
  li > h1, li > h2, li > h3, li > h4, li > h5, li > h6 { margin: 0; }
  li input[type="checkbox"] { margin-inline-end: 6px; accent-color: var(--blue); }
  hr { border: none; border-top: 1px solid var(--border); margin: 24px 0; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px; }
  th { text-align: start; padding: 8px 12px; border-bottom: 2px solid var(--border); color: var(--subtext); font-weight: 600; }
  td { padding: 8px 12px; border-bottom: 1px solid var(--surface); }
  img { max-width: 100%; border-radius: 8px; margin: 8px 0; }
  video { max-width: 100%; border-radius: 8px; margin: 8px 0; }
  audio { max-width: 100%; margin: 8px 0; }
  .footer {
    margin-top: 48px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    font-size: 12px;
    color: var(--muted);
    text-align: center;
  }
${document.documentElement.dataset.twoColor ? TWO_COLOR_STYLES : ""}</style>
</head>
<body${dir === "rtl" ? ' dir="rtl"' : ""}>
${body}
<div class="footer" dir="ltr">Published with <a href="https://github.com/thejacedev/Noteriv">Noteriv</a></div>
</body>
</html>`;
}

/** Prompt user where to save, write HTML, and open it */
export async function publishNote(content: string, title: string): Promise<string | null> {
  if (!window.electronAPI) return null;
  const html = generatePublishHTML(content, title);
  const defaultPath = `${title.replace(/[^a-zA-Z0-9-_ ]/g, "")}.html`;
  const filePath = await window.electronAPI.saveHtmlDialog(defaultPath);
  if (!filePath) return null;
  const success = await window.electronAPI.writeFile(filePath, html);
  return success ? filePath : null;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
