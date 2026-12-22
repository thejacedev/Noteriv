/**
 * An HTML file from the vault, made ready to be shown in View mode (issue 119).
 *
 * The page is drawn in a frame that may not run scripts, and a file in the
 * vault is not trusted: it may have come from the web clipper, a sync or a
 * download. What could run, load another page or send something is taken out
 * as well, so that nothing hangs on the frame alone.
 *
 * A link in the page must not open in the frame, and WebKit runs no
 * listeners in a page that may not run scripts, so a click on one cannot be
 * heard. Each link is therefore given an address within the page,
 * `#noteriv-link-3`, which the viewer sees the frame go to and looks up.
 */
import { folderOf, isExternalPath, joinPath, percentDecode } from "./link-resolve";

export function isHtmlFile(filePath: string): boolean {
  return /\.html?$/i.test(filePath);
}

/** Where a link in the page leads. */
export type PageLink = { kind: "web"; url: string } | { kind: "file"; path: string };

/** A file of the vault that an address in the page names, as a path inside the vault. Null for anything else. */
export function pageFile(address: string, pagePath: string): string | null {
  const trimmed = address.trim();
  if (!trimmed || trimmed.startsWith("//") || isExternalPath(trimmed) || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
  const path = percentDecode(trimmed.replace(/[?#].*$/, ""));
  if (!path) return null;
  // "/style.css" starts at the top, which here is the top of the vault.
  return joinPath(path.startsWith("/") ? "" : folderOf(pagePath), path.replace(/^\/+/, "")) || null;
}

/** Null for a link that leads nowhere the app opens, such as `javascript:`. */
export function pageLink(address: string, pagePath: string): PageLink | null {
  const trimmed = address.trim();
  if (/^(https?|mailto):/i.test(trimmed)) return { kind: "web", url: trimmed };
  if (trimmed.startsWith("//")) return { kind: "web", url: `https:${trimmed}` };
  const path = pageFile(trimmed, pagePath);
  return path ? { kind: "file", path } : null;
}

const LINK_MARK = "#noteriv-link-";

/** The number of the link a frame has gone to, or null when it is at a place of the page's own. */
export function linkNumber(hash: string): number | null {
  if (!hash.startsWith(LINK_MARK)) return null;
  const number = Number(hash.slice(LINK_MARK.length));
  return Number.isInteger(number) && number >= 0 ? number : null;
}

/** Reads the files beside the page. Null when there is no such file. */
export interface PageFiles {
  text: (path: string) => Promise<string | null>;
  picture: (path: string) => Promise<string | null>;
}

export interface PreparedPage {
  html: string;
  links: PageLink[];
}

const TAKEN_OUT = "script, base, iframe, frame, object, embed, portal, meta[http-equiv], template";

export async function preparePage(source: string, pagePath: string, files: PageFiles): Promise<PreparedPage> {
  const doc = new DOMParser().parseFromString(source, "text/html");
  const links: PageLink[] = [];
  for (const el of doc.querySelectorAll(TAKEN_OUT)) el.remove();

  // The app's Linux AppImage cannot play anything, and a player in it can
  // freeze the window. The file's own tab has a player that knows.
  for (const el of doc.querySelectorAll("audio, video")) {
    const src = el.getAttribute("src") ?? el.querySelector("source")?.getAttribute("src") ?? "";
    const link = doc.createElement("a");
    link.setAttribute("href", src);
    link.textContent = percentDecode(src.replace(/[?#].*$/, "").split("/").pop() ?? "") || el.nodeName.toLowerCase();
    el.replaceWith(link);
  }

  for (const el of doc.querySelectorAll("*")) {
    for (const { name } of [...el.attributes]) {
      if (/^on/i.test(name) || /^(target|ping|action|formaction|srcdoc)$/i.test(name)) el.removeAttribute(name);
    }
  }

  for (const el of doc.querySelectorAll("a, area")) {
    const address = el.getAttribute("href") ?? el.getAttribute("xlink:href");
    el.removeAttribute("xlink:href");
    if (address === null || address.trim().startsWith("#")) continue;
    const link = pageLink(address, pagePath);
    if (!link) {
      el.removeAttribute("href");
      continue;
    }
    el.setAttribute("href", `${LINK_MARK}${links.length}`);
    if (!el.hasAttribute("title")) el.setAttribute("title", link.kind === "web" ? link.url : link.path);
    links.push(link);
  }

  const waiting: Promise<void>[] = [];
  for (const el of doc.querySelectorAll("img")) {
    const path = pageFile(el.getAttribute("src") ?? "", pagePath);
    if (!path) continue;
    // Other sizes of a picture in the vault are other files; one is enough.
    el.removeAttribute("srcset");
    el.closest("picture")?.querySelectorAll("source").forEach((other) => other.remove());
    waiting.push(files.picture(path).then((data) => { if (data) el.setAttribute("src", data); }));
  }
  for (const el of doc.querySelectorAll("link")) {
    const isStyle = /\bstylesheet\b/i.test(el.getAttribute("rel") ?? "");
    const path = isStyle ? pageFile(el.getAttribute("href") ?? "", pagePath) : null;
    if (path) {
      waiting.push(files.text(path).then((css) => {
        if (css === null) return;
        const style = doc.createElement("style");
        const media = el.getAttribute("media");
        if (media) style.setAttribute("media", media);
        style.textContent = css.replace(/<\/style/gi, "<\\/style");
        el.replaceWith(style);
      }));
    } else if (!isStyle) {
      el.remove();
    }
  }
  await Promise.all(waiting);

  // A page that says nothing about its own look is black on white, as in a browser.
  const doctype = doc.doctype ? "<!DOCTYPE html>\n" : "";
  return { html: doctype + doc.documentElement.outerHTML, links };
}
