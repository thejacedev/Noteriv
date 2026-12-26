"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { writeClipboard } from "@/lib/editor-clipboard";
import { childPath } from "@/lib/file-path";
import { linkNumber, preparePage, type PageLink } from "@/lib/html-page";
import { applyTheme, readColor, type ThemeColors } from "@/lib/html-theme";
import { vaultRelative } from "@/lib/vault-links";

interface HtmlViewProps {
  content: string;
  filePath: string;
  vaultPath: string;
  onOpenFile: (filePath: string) => void;
  onOpenWeb: (url: string) => void;
  /** Show the page in the colors of the app's theme (issue 142). */
  matchTheme?: boolean;
}

const PICTURE_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp", avif: "image/avif", ico: "image/x-icon",
};

/** How often the frame is asked whether a link in it was clicked. */
const LINK_CHECK_MS = 120;

/** The app's colors as they are now, whatever a theme writes them as. */
function currentTheme(): ThemeColors | null {
  const probe = document.createElement("span");
  probe.style.display = "none";
  document.body.append(probe);
  const read = (name: string) => {
    probe.style.color = "";
    probe.style.color = `var(${name})`;
    return readColor(getComputedStyle(probe).color);
  };
  const [background, text, accent] = ["--bg-primary", "--text-primary", "--accent"].map(read);
  probe.remove();
  return background && text && accent ? { background, text, accent } : null;
}

/** An HTML file as a page, for reading (issue 119). Its scripts do not run. */
export default function HtmlView({ content, filePath, vaultPath, onOpenFile, onOpenWeb, matchTheme = false }: HtmlViewProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<{ address: string; links: PageLink[]; filePath: string } | null>(null);
  // Something in the window is being dragged: over the frame its moves would be lost.
  const [dragging, setDragging] = useState(false);
  // Where the page was scrolled to, so that a change to the file does not lose the place.
  const placeRef = useRef<{ filePath: string; x: number; y: number } | null>(null);
  // The address the frame has finished loading.
  const loadedRef = useRef<string | null>(null);
  /** The address of the page that is in the theme's colors: until then it is not shown in its own. */
  const [themed, setThemed] = useState<string | null>(null);
  const opened = useRef({ onOpenFile, onOpenWeb });
  useEffect(() => { opened.current = { onOpenFile, onOpenWeb }; });

  useEffect(() => {
    let current = true;
    let address: string | null = null;
    const pagePath = vaultRelative(vaultPath, filePath) ?? "";
    const files = {
      text: async (path: string) => (await window.electronAPI?.readFile(`${vaultPath}/${path}`)) ?? null,
      picture: async (path: string) => {
        const type = PICTURE_TYPES[path.split(".").pop()?.toLowerCase() ?? ""];
        const data = type ? await window.electronAPI?.readBinaryFile(`${vaultPath}/${path}`) : null;
        return data ? `data:${type};base64,${data}` : null;
      },
    };
    const orNull = <T,>(read: (path: string) => Promise<T | null>) => (path: string) => read(path).catch(() => null);
    void preparePage(content, pagePath, { text: orNull(files.text), picture: orNull(files.picture) }).then(({ html, links }) => {
      if (!current) return;
      address = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      setPage({ address, links, filePath });
    });
    return () => {
      current = false;
      if (address) URL.revokeObjectURL(address);
    };
  }, [content, filePath, vaultPath]);

  // The theme's colors, as soon as the page can be read, once more when its
  // pictures and styles from the web have arrived, and whenever the theme changes.
  useEffect(() => {
    if (!page || !matchTheme) return;
    let undo: (() => void) | null = null;
    let colors = "";
    let frame = 0;
    let stopped = false;
    const apply = (again: boolean) => {
      const doc = frameRef.current?.contentDocument;
      if (stopped || !doc) return;
      setThemed(page.address);
      const theme = currentTheme();
      if (!theme) return;
      const now = JSON.stringify(theme);
      if (!again && now === colors) return;
      colors = now;
      undo?.();
      undo = null;
      try {
        undo = applyTheme(doc, theme);
      } catch (error) {
        console.error("This page could not be shown in the theme's colors", error);
      }
    };
    const wait = () => {
      const doc = frameRef.current?.contentDocument;
      if (doc?.URL.startsWith(page.address) && doc.readyState !== "loading" && doc.body) {
        apply(true);
        if (doc.readyState !== "complete") doc.defaultView?.addEventListener("load", () => apply(true), { once: true });
      } else {
        frame = requestAnimationFrame(wait);
      }
    };
    wait();
    const watch = new MutationObserver(() => { if (undo) apply(false); });
    watch.observe(document.documentElement, { attributes: true });
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      watch.disconnect();
      undo?.();
      setThemed(null);
    };
  }, [page, matchTheme]);

  // A click on a link takes the frame to the link's number: see lib/html-page.
  useEffect(() => {
    if (!page) return;
    const timer = setInterval(() => {
      const frame = frameRef.current?.contentWindow;
      if (!frame) return;
      try {
        if (loadedRef.current !== page.address) return;
        placeRef.current = { filePath: page.filePath, x: frame.scrollX, y: frame.scrollY };
        const number = linkNumber(frame.location.hash);
        if (number === null) return;
        // Back to the page's own address, so that the same link can be clicked again.
        frame.history.replaceState(null, "", page.address);
        const link = page.links[number];
        if (link?.kind === "web") opened.current.onOpenWeb(link.url);
        // One step at a time, so a Windows vault gets its own separator throughout.
        else if (link) opened.current.onOpenFile(link.path.split("/").reduce(childPath, vaultPath));
      } catch {
        // The frame is between two pages.
      }
    }, LINK_CHECK_MS);
    return () => clearInterval(timer);
  }, [page, vaultPath]);

  // A click in the frame takes the keyboard with it, and the app's shortcuts
  // would stop working. The box around it takes the keyboard back.
  useEffect(() => {
    const takeBack = () => {
      if (document.activeElement !== frameRef.current || !frameRef.current) return;
      setTimeout(() => boxRef.current?.focus({ preventScroll: true }), 0);
    };
    const press = () => setDragging(true);
    const release = () => setDragging(false);
    const move = (e: MouseEvent) => { if (e.buttons === 0) setDragging(false); };
    window.addEventListener("blur", takeBack);
    window.addEventListener("mousedown", press, true);
    window.addEventListener("mouseup", release, true);
    window.addEventListener("dragend", release, true);
    window.addEventListener("mousemove", move, true);
    return () => {
      window.removeEventListener("blur", takeBack);
      window.removeEventListener("mousedown", press, true);
      window.removeEventListener("mouseup", release, true);
      window.removeEventListener("dragend", release, true);
      window.removeEventListener("mousemove", move, true);
    };
  }, []);

  const handleLoad = useCallback(() => {
    const frame = frameRef.current;
    const place = placeRef.current;
    loadedRef.current = page?.address ?? null;
    try {
      if (place && place.filePath === filePath) frame?.contentWindow?.scrollTo(place.x, place.y);
      // Where a frame's right-click can be heard (not in WebKit), the app's own menu is shown for it.
      frame?.contentDocument?.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const box = frame.getBoundingClientRect();
        boxRef.current?.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + e.clientX, clientY: box.top + e.clientY })
        );
      });
    } catch {}
  }, [filePath, page]);

  const handleKeyDown = (e: KeyboardEvent) => {
    const frame = frameRef.current?.contentWindow;
    const doc = frameRef.current?.contentDocument;
    if (!frame || !doc || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === "c") {
      const text = doc.getSelection()?.toString();
      if (!text) return;
      void writeClipboard(text);
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === "a") {
      if (doc.body) doc.getSelection()?.selectAllChildren(doc.body);
    } else if (mod) {
      return;
    } else {
      const screen = frame.innerHeight * 0.9;
      const down: Record<string, number> = {
        ArrowDown: 40, ArrowUp: -40, PageDown: screen, PageUp: -screen,
        " ": e.shiftKey ? -screen : screen, Home: -1e9, End: 1e9,
      };
      const across: Record<string, number> = { ArrowLeft: -40, ArrowRight: 40 };
      if (!(e.key in down) && !(e.key in across)) return;
      frame.scrollBy(across[e.key] ?? 0, down[e.key] ?? 0);
    }
    e.preventDefault();
  };

  return (
    <div ref={boxRef} className="html-view" tabIndex={-1} onKeyDown={handleKeyDown}>
      {page && (
        <iframe
          ref={frameRef}
          src={page.address}
          title={filePath}
          // No scripts, forms, pop-ups or downloads. "Same origin" only lets the app look into the page.
          sandbox="allow-same-origin"
          referrerPolicy="no-referrer"
          tabIndex={-1}
          onLoad={handleLoad}
          className={matchTheme ? "html-view-themed" : undefined}
          style={{
            pointerEvents: dragging ? "none" : undefined,
            visibility: matchTheme && themed !== page.address ? "hidden" : undefined,
          }}
        />
      )}
      {/* The frame would keep the window's own edge from being dragged. */}
      <div className="html-view-edge" />
    </div>
  );
}
