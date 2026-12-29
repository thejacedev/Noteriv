import type { InlineContext, InlineRenderer, InlineReplacement } from "../types";
import { folderOf, joinPath, parseDestination, percentDecode } from "@/lib/link-resolve";
import { looseFilePath, peekLinkIndex, vaultRelative } from "@/lib/vault-links";
import { withoutImageData } from "@/lib/embedded-images";
import { playerKind } from "@/lib/media-files";
import { armMediaPlayers, listenForMediaStarts, localMediaTag, remoteMediaTag } from "./media-player";

// Global EditorView reference — set by Editor.tsx
let _editorView: any = null;
export function setEditorViewForImages(view: any) { _editorView = view; }

// Cache of loaded images: absolute path → data URL
const imageCache = new Map<string, string>();
// Loads in flight, shared so that every <img> waiting on a file gets it. A
// second element for the same file (the editor re-creates them when it
// re-renders) used to be told "not loaded" and was never tried again.
const loadingPaths = new Map<string, Promise<string | null>>();

/**
 * The file on disk that an image's source names, or null for a web address.
 *
 * `src` is the text between `](` and `)` and `notePath` the note it is
 * written in. The path is worked out by the rule every link follows
 * (`link-resolve.ts`): from the top of the vault, from the note's folder, or
 * by name. That needs the list of the vault's files, which is loaded in the
 * background; until it is there, and for a file the list does not hold
 * (one just saved, or one in a hidden folder such as `.imgs`), the source is
 * read the way it always was, as a path from the top of the vault.
 *
 * A note opened from outside the vault (issue 130) has its pictures beside
 * it, never in the vault that happens to be open.
 */
export function vaultImagePath(vaultPath: string, notePath: string | null | undefined, src: string): string | null {
  if (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("data:") || src.startsWith("file://")) {
    return null;
  }
  const { path } = parseDestination(src);
  const loose = looseFilePath(vaultPath, notePath, percentDecode(path) ?? path);
  if (loose !== null) return loose;
  const from = (notePath ? vaultRelative(vaultPath, notePath) : null) ?? "";
  const found = peekLinkIndex(vaultPath)?.markdown(from, path);
  if (found) return `${vaultPath}/${found}`;
  // "../" leads to one place, whether or not the list knows the file yet.
  // ("./" does not: with nothing beside the note it is read from the top.)
  if (path.startsWith("../")) {
    const beside = joinPath(folderOf(from), percentDecode(path) ?? path);
    if (beside) return `${vaultPath}/${beside}`;
  }
  return `${vaultPath}/${src}`;
}

function resolveToAbsPath(src: string, notePath: string | undefined): string | null {
  const vaultPath = document.querySelector("[data-vault-path]")?.getAttribute("data-vault-path");
  // With no vault open, a note opened by itself still has its own folder.
  if (!vaultPath && !notePath) return null;
  return vaultImagePath(vaultPath || "", notePath, src);
}

function getMime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const mimes: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
    gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp",
  };
  return mimes[ext] || "image/png";
}

function loadLocalImage(absPath: string): Promise<string | null> {
  if (imageCache.has(absPath)) return Promise.resolve(imageCache.get(absPath)!);
  const inFlight = loadingPaths.get(absPath);
  if (inFlight) return inFlight;

  const load = (async () => {
    try {
      if (!window.electronAPI?.readBinaryFile) return null;
      const base64 = await window.electronAPI.readBinaryFile(absPath);
      if (!base64) return null;
      const dataUrl = `data:${getMime(absPath)};base64,${base64}`;
      imageCache.set(absPath, dataUrl);
      return dataUrl;
    } catch {
      return null;
    } finally {
      loadingPaths.delete(absPath);
    }
  })();
  loadingPaths.set(absPath, load);
  return load;
}

function loadPendingImages() {
  const imgs = document.querySelectorAll("img[data-local-src]:not([data-loaded])");
  imgs.forEach(async (img) => {
    const absPath = img.getAttribute("data-local-src");
    if (!absPath) return;
    img.setAttribute("data-loaded", "pending");
    const dataUrl = await loadLocalImage(absPath);
    if (dataUrl && img.isConnected) {
      (img as HTMLImageElement).src = dataUrl;
      // Only for the wait: it would show through a transparent image.
      (img as HTMLImageElement).style.background = "";
      img.setAttribute("data-loaded", "true");
    }
  });
}

let pollInterval: ReturnType<typeof setInterval> | null = null;
function ensurePolling() {
  if (pollInterval) return;
  pollInterval = setInterval(() => {
    loadPendingImages();
    armMediaPlayers();
  }, 300);
}
ensurePolling();
listenForMediaStarts();

// --- Resize handling ---
// Attach resize handles to rendered images via DOM mutation observer + event delegation

let resizeListenerAttached = false;

function attachResizeListeners() {
  if (resizeListenerAttached) return;
  resizeListenerAttached = true;

  let activeResize: {
    img: HTMLImageElement;
    container: HTMLElement;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    dir: string;
  } | null = null;

  const deselect = (except?: Element) => {
    document.querySelectorAll(".md-img-wrapper.selected").forEach((el) => {
      if (el !== except) el.classList.remove("selected");
    });
  };

  document.addEventListener("mousedown", (e) => {
    const target = e.target as HTMLElement;

    // Click on resize handle
    if (target.classList.contains("md-img-resize-handle")) {
      e.preventDefault();
      e.stopPropagation();
      const container = target.parentElement;
      const img = container?.querySelector("img") as HTMLImageElement | null;
      if (!container || !img) return;
      activeResize = {
        img,
        container,
        startX: e.clientX,
        startY: e.clientY,
        startW: img.offsetWidth,
        startH: img.offsetHeight,
        dir: target.getAttribute("data-dir") || "se",
      };
      return;
    }

    // Click on image — toggle selected state
    if (target.tagName === "IMG" && target.classList.contains("md-inline-img") && !target.closest("a")) {
      const wrapper = target.closest(".md-img-wrapper");
      if (wrapper) {
        deselect(wrapper);
        wrapper.classList.toggle("selected");
      }
      return;
    }

    // Click elsewhere — deselect all
    deselect();
  }, true);

  // Back to the text: a picture stays the same element while the cursor moves.
  document.addEventListener("keydown", () => deselect(), true);

  document.addEventListener("mousemove", (e) => {
    if (!activeResize) return;
    e.preventDefault();
    const dx = e.clientX - activeResize.startX;
    const dy = e.clientY - activeResize.startY;
    const dir = activeResize.dir;
    const ratio = activeResize.startH / activeResize.startW;

    let newW = activeResize.startW;
    let newH = activeResize.startH;

    if (dir === "e" || dir === "ne" || dir === "se") newW = activeResize.startW + dx;
    if (dir === "w" || dir === "nw" || dir === "sw") newW = activeResize.startW - dx;
    if (dir === "s" || dir === "se" || dir === "sw") newH = activeResize.startH + dy;
    if (dir === "n" || dir === "ne" || dir === "nw") newH = activeResize.startH - dy;

    newW = Math.max(50, newW);
    newH = Math.max(30, newH);

    // Corners maintain aspect ratio
    if (dir === "nw" || dir === "ne" || dir === "sw" || dir === "se") {
      newH = Math.round(newW * ratio);
    }

    activeResize.img.style.width = `${newW}px`;
    activeResize.img.style.height = `${newH}px`;
    activeResize.container.style.width = `${newW}px`;
  });

  document.addEventListener("mouseup", () => {
    if (!activeResize) return;
    const img = activeResize.img;
    const width = Math.round(img.offsetWidth);
    const height = Math.round(img.offsetHeight);

    const from = parseInt(activeResize.container.getAttribute("data-from") || "");
    const to = parseInt(activeResize.container.getAttribute("data-to") || "");
    const originalMd = activeResize.container.getAttribute("data-md") || "";

    // Only where the picture still is: the note may have changed since it was drawn.
    const written: string = _editorView && !isNaN(from) && !isNaN(to) ? _editorView.state.sliceDoc(from, to) : "";
    if (written && withoutImageData(written, "…") === originalMd) {
      const mdMatch = written.match(/^!\[([^\]]*?)(?:\|(\d+(?:x\d+)?))?\]\(([^)]+)\)$/);
      if (mdMatch) {
        const alt = mdMatch[1];
        const src = mdMatch[3];
        const newMd = `![${alt}|${width}x${height}](${src})`;
        _editorView.dispatch({ changes: { from, to, insert: newMd } });
      }
    }

    activeResize = null;
  });
}

attachResizeListeners();

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * An <img> for a file inside the vault. Uses the cached data URL when the file
 * has been loaded already; otherwise a placeholder that the loader above fills.
 * `attrs` is extra attribute text such as ` style="width:160px"`.
 */
export function localImageTag(absPath: string, alt: string, attrs = "", className = "md-inline-img"): string {
  const cached = imageCache.get(absPath);
  if (cached) {
    return `<img src="${cached}" alt="${escapeAttr(alt)}" class="${className}"${attrs}/>`;
  }
  return `<img src="" alt="${escapeAttr(alt)}" data-local-src="${escapeAttr(absPath)}" class="${className}"${attrs}/>`;
}

/** The name a player goes by when the link gives none: the file's name, as it is written. */
function fileLabel(path: string): string {
  const name = path.replace(/[?#].*$/, "").split("/").pop() || path;
  return percentDecode(name) ?? name;
}

export const imageRenderer: InlineRenderer = {
  name: "images",
  priority: 10,

  find(text: string, offset: number, context?: InlineContext): InlineReplacement[] {
    const results: InlineReplacement[] = [];
    // Match ![alt](src), ![alt|WIDTH](src), ![alt|WIDTHxHEIGHT](src)
    const regex = /!\[([^\]]*?)(?:\|(\d+(?:x\d+)?))?\]\(([^)]+)\)/g;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const alt = match[1];
      const sizeStr = match[2]; // "300" or "300x200"
      const rawSrc = match[3];
      const fullMatch = match[0];
      const absPath = resolveToAbsPath(rawSrc, context?.notePath);

      let sizeStyle = "";
      if (sizeStr) {
        const parts = sizeStr.split("x");
        const w = parts[0];
        const h = parts[1];
        sizeStyle = ` style="width:${w}px${h ? `;height:${h}px` : ""}"`;
      }
      const from = offset + match.index;
      const to = from + fullMatch.length;

      // Sound and video written the way a picture is: a player, as for
      // `![[clip.mp4]]`. Other apps write this form when wiki links are off.
      const destination = parseDestination(rawSrc).path;
      const playing = playerKind(destination.replace(/[?#].*$/, ""));
      if (playing) {
        const label = alt || fileLabel(destination);
        results.push({
          from,
          to,
          html: absPath ? localMediaTag(absPath, playing, label) : remoteMediaTag(rawSrc, playing, label),
          className: `md-embed-wrapper md-embed-${playing}`,
          media: "player",
        });
        continue;
      }

      let imgTag: string;
      if (absPath) {
        const cached = imageCache.get(absPath);
        if (cached) {
          imgTag = `<img src="${cached}" alt="${escapeAttr(alt)}" class="md-inline-img"${sizeStyle}/>`;
        } else {
          const placeholderStyle = `min-height:24px;background:#313244;border-radius:4px${sizeStr ? `;width:${sizeStr.split("x")[0]}px` : ""}`;
          imgTag = `<img src="" alt="${escapeAttr(alt)}" data-local-src="${escapeAttr(absPath)}" class="md-inline-img" style="${placeholderStyle}"/>`;
        }
      } else {
        imgTag = `<img src="${escapeAttr(rawSrc)}" alt="${escapeAttr(alt)}" class="md-inline-img"${sizeStyle}/>`;
      }

      if (context?.fixedPictures) {
        results.push({ from, to, html: `<span class="md-img-wrapper">${imgTag}</span>`, className: "md-image" });
        continue;
      }

      const handles = `<span class="md-img-resize-handle nw" data-dir="nw"></span><span class="md-img-resize-handle n" data-dir="n"></span><span class="md-img-resize-handle ne" data-dir="ne"></span><span class="md-img-resize-handle e" data-dir="e"></span><span class="md-img-resize-handle se" data-dir="se"></span><span class="md-img-resize-handle s" data-dir="s"></span><span class="md-img-resize-handle sw" data-dir="sw"></span><span class="md-img-resize-handle w" data-dir="w"></span>`;
      const html = `<span class="md-img-wrapper" data-from="${from}" data-to="${to}" data-md="${escapeAttr(withoutImageData(fullMatch, "…"))}">${imgTag}${handles}</span>`;

      results.push({ from, to, html, className: "md-image" });
    }

    return results;
  },
};
