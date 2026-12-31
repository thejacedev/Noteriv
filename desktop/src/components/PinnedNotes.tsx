"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { extractEmbedSection } from "@/lib/embed-utils";
import { noteTitleOf } from "@/lib/file-path";
import { NOTE_PATH_ATTRIBUTE } from "@/lib/note-path";
import { changePinned, fullPath, PIN_COLORS, placePinned, shownAt, SMALLEST, togglePinned, type PinnedNote } from "@/lib/pinned-notes";
import { defaultDirection, noteDirection, onDefaultDirectionChange } from "@/lib/text-direction";
import { useNoteFont } from "@/lib/use-fonts";
import { unloadPlayers } from "./markdown/renderers/media-player";
import { useNoteHtml, useNoteText } from "./markdown/note-text";
import "../styles/pinned-notes.css";

interface PinnedNotesProps {
  vaultPath: string;
  notes: PinnedNote[];
  onChange: (change: (notes: PinnedNote[]) => PinnedNote[]) => void;
  onOpen: (path: string) => void;
  /** The note's icon, where icons are shown. */
  iconOf: (path: string) => string | null;
  /** What the home screen has without pinned notes, below them. */
  children: ReactNode;
}

/** The pinned notes as sticky notes, shown while no file is open (issue 181). */
export default function PinnedNotes({ vaultPath, notes, onChange, onOpen, iconOf, children }: PinnedNotesProps) {
  const deskRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);

  useLayoutEffect(() => {
    const desk = deskRef.current;
    if (!desk) return;
    const measure = () => setRoom(desk.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(desk);
    return () => observer.disconnect();
  }, []);

  // A note that was just pinned gets its place now that the room is known.
  useEffect(() => {
    if (room > 0) onChange((list) => placePinned(list, room));
  }, [room, notes, onChange]);

  // In an order that stays: a note that comes to the top must not be taken
  // out of the page while it is dragged.
  const inOrder = useMemo(
    () => notes.map((note, i) => ({ note, layer: i + 1 })).sort((a, b) => (a.note.path < b.note.path ? -1 : 1)),
    [notes]
  );

  return (
    <div className="pins">
      <div ref={deskRef} className="pins-desk">
        {room > 0 && inOrder.map(({ note, layer }) => note.x !== undefined && (
          <Sticky
            key={note.path}
            note={note}
            layer={layer}
            room={room}
            path={fullPath(note.path, vaultPath)}
            vaultPath={vaultPath}
            icon={iconOf(fullPath(note.path, vaultPath))}
            onChange={(change) => onChange((list) => changePinned(list, note.path, change))}
            onUnpin={() => onChange((list) => (list.includes(note) ? togglePinned(list, note.path) : list))}
            onOpen={() => onOpen(fullPath(note.path, vaultPath))}
          />
        ))}
      </div>
      {children}
    </div>
  );
}

interface StickyProps {
  note: PinnedNote;
  layer: number;
  room: number;
  path: string;
  vaultPath: string;
  icon: string | null;
  onChange: (change: Partial<PinnedNote>) => void;
  onUnpin: () => void;
  onOpen: () => void;
}

type Held = { kind: "move" | "size"; dx: number; dy: number };

function Sticky({ note, layer, room, path, vaultPath, icon, onChange, onUnpin, onOpen }: StickyProps) {
  const text = useNoteText(path, true);
  const section = useMemo(() => (typeof text === "string" ? extractEmbedSection(text, null) : null), [text]);
  const html = useNoteHtml(section, vaultPath, path);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fallback = useSyncExternalStore(onDefaultDirectionChange, defaultDirection, () => "ltr" as const);
  const [held, setHeld] = useState<Held | null>(null);
  const name = noteTitleOf(path);

  // The note goes away: a player in it lets go of its file first.
  useEffect(() => {
    const body = bodyRef.current;
    return () => unloadPlayers(body);
  }, [html]);

  const font = useNoteFont(text);
  const at = shownAt(note, room);
  let { x, y, width } = at;
  let height = note.height;
  if (held?.kind === "move") {
    x = Math.max(0, Math.min(at.x + held.dx, room - width));
    y = Math.max(0, at.y + held.dy);
  } else if (held?.kind === "size") {
    width = Math.max(SMALLEST.width, Math.min(at.width + held.dx, room - at.x));
    height = Math.max(SMALLEST.height, note.height + held.dy);
  }

  /** Follows the pointer from a press until it is let go. */
  const hold = (kind: Held["kind"]) => (press: React.PointerEvent<HTMLElement>) => {
    if (press.button !== 0 || (press.target as HTMLElement).closest("button")) return;
    press.preventDefault();
    const grip = press.currentTarget;
    grip.setPointerCapture(press.pointerId);
    const from = { x: press.clientX, y: press.clientY };
    let last: Held | null = null;
    const move = (event: PointerEvent) => {
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      if (!last && Math.hypot(dx, dy) < 4) return;
      last = { kind, dx, dy };
      setHeld(last);
    };
    const end = (event: Event) => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", end);
      setHeld(null);
      if (!last || event.type !== "pointerup") return;
      onChange(
        kind === "move"
          ? { x: Math.round(Math.max(0, Math.min(at.x + last.dx, room - at.width))), y: Math.round(Math.max(0, at.y + last.dy)) }
          : {
              width: Math.round(Math.max(SMALLEST.width, Math.min(at.width + last.dx, room - at.x))),
              height: Math.round(Math.max(SMALLEST.height, note.height + last.dy)),
            }
      );
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
  };

  return (
    <section
      className={`pin pin-${note.color}${held ? " pin-held" : ""}`}
      style={{ left: x, top: y, width, height, zIndex: held ? 1000 : layer }}
      aria-label={name}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest("button, a, .md-wikilink, .md-media, .md-spoiler")) onOpen();
      }}
    >
      <header className="pin-head" onPointerDown={hold("move")} title={`${path}\nDrag to move it, double-click to open it`}>
        {icon && <span className="pin-icon" aria-hidden="true">{icon}</span>}
        <span className="pin-name">{name}</span>
        <button type="button" className="pin-button" title="Open" aria-label={`Open ${name}`} onClick={onOpen}>
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M6.5 3.5H3.8a1 1 0 0 0-1 1v7.7a1 1 0 0 0 1 1h7.7a1 1 0 0 0 1-1V9.5M9.5 2.8h3.7v3.7M13 3L7.6 8.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="pin-button" title="Unpin from the home screen" aria-label={`Unpin ${name}`} onClick={onUnpin}>
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="pin-body">
        {text === undefined ? null : text === null ? (
          <p className="pin-none">This note is no longer there.</p>
        ) : html ? (
          <div
            ref={bodyRef}
            className="embed-content"
            {...{ [NOTE_PATH_ATTRIBUTE]: path }}
            dir={noteDirection(text, fallback)}
            style={font}
            // The app opens the links it knows before the click gets here. No
            // other link in a note may take the app's own window to its page.
            onClick={(e) => { if ((e.target as HTMLElement).closest("a")) e.preventDefault(); }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <p className="pin-none">Empty</p>
        )}
      </div>
      <footer className="pin-foot">
        {PIN_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className={`pin-dot pin-${color}${color === note.color ? " pin-dot-on" : ""}`}
            title={color[0].toUpperCase() + color.slice(1)}
            aria-label={`Make it ${color}`}
            aria-pressed={color === note.color}
            onClick={() => { if (color !== note.color) onChange({ color }); }}
          />
        ))}
        <span className="pin-corner" onPointerDown={hold("size")} title="Drag to change the size" />
      </footer>
    </section>
  );
}
