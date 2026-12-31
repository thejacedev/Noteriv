"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { extractEmbedSection } from "@/lib/embed-utils";
import { noteTitleOf, parentFolderOf } from "@/lib/file-path";
import { folderLine, previewKind, previewPosition, whenChanged } from "@/lib/hover-previews";
import { defaultDirection, noteDirection } from "@/lib/text-direction";
import { useNoteFont } from "@/lib/use-fonts";
import { useObjectUrl } from "./canvas/media";
import { useNoteHtml, useNoteText } from "./markdown/note-text";
import "../styles/hover-preview.css";

/** How long the pointer has to rest before the first preview shows, and before another one takes its place. */
const FIRST_PAUSE = 550;
const NEXT_PAUSE = 120;

/** More than fits: the rest of a long note is not drawn for nothing. */
const MOST_LINES = 40;

interface HoverPreviewProps {
  vault: Vault | null;
  /** The text of an open note, with what is not saved yet. */
  openText: (path: string) => string | undefined;
}

/**
 * Shows the note or picture the pointer rests on in the file list or the tab
 * bar (issue 179). Rows and tabs say what they are with `data-preview`, the
 * file's path. It only shows: a click goes to what is under it.
 */
export default function HoverPreview({ vault, openText }: HoverPreviewProps) {
  const [target, setTarget] = useState<{ path: string; element: HTMLElement } | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    shown.current = target !== null;
  }, [target]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** What the pointer is on. Once it was clicked nothing shows for it until the pointer has left. */
    let over: Element | null = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const hide = () => {
      stop();
      setTarget(null);
    };
    const onOver = (event: PointerEvent) => {
      const element = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-preview]") : null;
      if (element === over) return;
      over = element;
      stop();
      if (!element || event.buttons !== 0) {
        setTarget(null);
        return;
      }
      timer = setTimeout(() => {
        const path = element.dataset.preview;
        // Not over a menu, and not over a name that is being typed.
        if (!path || !element.isConnected || element.querySelector("input") || document.querySelector(".ctx-menu")) setTarget(null);
        else setTarget({ path, element });
      }, shown.current ? NEXT_PAUSE : FIRST_PAUSE);
    };
    const onLeave = () => {
      over = null;
      hide();
    };
    const away = ["pointerdown", "keydown", "wheel", "dragstart", "contextmenu"] as const;
    document.addEventListener("pointerover", onOver);
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    for (const name of away) document.addEventListener(name, hide, { capture: true, passive: true });
    return () => {
      stop();
      document.removeEventListener("pointerover", onOver);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      for (const name of away) document.removeEventListener(name, hide, { capture: true });
    };
  }, []);

  if (!target) return null;
  return <Preview key={target.path} path={target.path} element={target.element} vault={vault} openText={openText(target.path)} />;
}

function Preview({ path, element, vault, openText }: { path: string; element: HTMLElement; vault: Vault | null; openText: string | undefined }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const kind = previewKind(path);
  const fromFile = useNoteText(path, kind === "note" && openText === undefined);
  const text = openText ?? fromFile;
  const font = useNoteFont(text);
  const image = useObjectUrl(path, kind === "image");
  const body = useMemo(() => (typeof text === "string" ? extractEmbedSection(text, null) : null), [text]);
  const html = useNoteHtml(body, vault?.path ?? "", path, MOST_LINES);

  // The folder is read for the file's date: there is no asking for one file's.
  const [changed, setChanged] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    void window.electronAPI?.readDir(parentFolderOf(path)).then((entries) => {
      if (!gone) setChanged(entries.find((entry) => entry.path === path)?.mtime ?? null);
    }).catch(() => {});
    return () => { gone = true; };
  }, [path]);

  // Nothing is shown before there is something to show.
  const ready = kind === "note" ? text !== undefined : image.url !== null || image.failed;
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const { left, top } = previewPosition(
      element.getBoundingClientRect(),
      element.dataset.previewSide === "below" ? "below" : "right",
      { width: box.offsetWidth, height: box.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }
    );
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  }, [element, ready, html, changed]);

  if (!ready) return null;
  const date = changed ? `Modified ${whenChanged(changed)}` : "";
  return (
    <div ref={boxRef} className="hover-preview" aria-hidden="true">
      <div className="hover-preview-page">
        {kind === "image" ? (
          image.url ? <img src={image.url} alt="" /> : <p className="hover-preview-none">This picture could not be read.</p>
        ) : html ? (
          <div className="embed-content" dir={noteDirection(text ?? "", defaultDirection())} style={font} dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <p className="hover-preview-none">{text === null ? "This note could not be read." : "Empty"}</p>
        )}
      </div>
      <div className="hover-preview-name">{kind === "image" ? path.split(/[\\/]/).pop() : noteTitleOf(path)}</div>
      <div className="hover-preview-about">{[folderLine(path, vault), date].filter(Boolean).join(" · ")}</div>
    </div>
  );
}
