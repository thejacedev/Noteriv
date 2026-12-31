"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { loadEmoji, recentEmoji, rememberEmoji, searchEmoji, type Emoji, type EmojiGroup } from "@/lib/emoji-search";
import { useReturnFocus } from "@/lib/return-focus";
import "../styles/emoji-picker.css";

const COLUMNS = 9;

/** One of each group, to go to it by. */
const GROUP_ICONS = ["😀", "👋", "🐵", "🍇", "🌍", "🎃", "👓", "🏧", "🏁"];

interface EmojiPickerProps {
  /** The point on screen it opens at. */
  at: { x: number; y: number };
  /** What it is for, such as Icon of “Plans”. */
  title: string;
  /** The icon there is now. */
  current: string | null;
  /** There is something to take away: an icon, or a text that is none. */
  removable: boolean;
  /** Null takes the icon away. */
  onPick: (emoji: string | null) => void;
  onClose: () => void;
}

/** A small window to pick an emoji in, for the icon of a note or a vault (issues 177 and 184). */
export default function EmojiPicker({ at, title, current, removable, onPick, onClose }: EmojiPickerProps) {
  const [groups, setGroups] = useState<EmojiGroup[]>([]);
  const [recent] = useState(() => recentEmoji(localStorage));
  const [group, setGroup] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const returnFocus = useReturnFocus();

  useEffect(() => {
    let gone = false;
    void loadEmoji().then((list) => { if (!gone) setGroups(list); });
    return () => { gone = true; };
  }, []);

  // One group at a time: a page with all of them is 1,800 pictures to draw.
  const searching = query.trim() !== "";
  const { last, shown } = useMemo((): { last: Emoji[]; shown: Emoji[] } => {
    if (searching) return { last: [], shown: searchEmoji(groups, query) };
    const named = new Map(groups.flatMap((g) => g.emoji).map((emoji) => [emoji.char, emoji]));
    return {
      last: group === 0 ? recent.map((char) => named.get(char) ?? { char, name: char, words: "" }) : [],
      shown: groups[group]?.emoji ?? [],
    };
  }, [groups, group, query, searching, recent]);
  const all = useMemo(() => [...last, ...shown], [last, shown]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - width - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - height - 8))}px`;
  }, [at]);

  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", away, true);
    return () => document.removeEventListener("mousedown", away, true);
  }, [onClose]);

  const close = () => {
    onClose();
    returnFocus();
  };
  const pick = (emoji: string | null) => {
    if (emoji) rememberEmoji(localStorage, emoji);
    close();
    onPick(emoji);
  };

  const move = (to: number) => {
    const next = Math.max(0, Math.min(all.length - 1, to));
    setSelected(next);
    gridRef.current?.querySelectorAll(".emoji-choice")[next]?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Its keys are its own: Ctrl+B in the search box does not hide the file list.
    e.stopPropagation();
    if (e.key === "Escape") close();
    else if (e.key === "Enter") { if (all[selected] && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); pick(all[selected].char); } }
    else if (e.key === "ArrowDown") { e.preventDefault(); move(selected + COLUMNS); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(selected - COLUMNS); }
    // In the text the arrows go through its letters, until they are at its end.
    else if (e.key === "ArrowRight" && (e.target as HTMLInputElement).selectionStart === query.length) { e.preventDefault(); move(selected + 1); }
    else if (e.key === "ArrowLeft" && (!searching || selected > 0)) { e.preventDefault(); move(selected - 1); }
  };

  const grid = (emoji: Emoji[], from: number) => (
    <div className="emoji-grid">
      {emoji.map(({ char, name }, i) => (
        <button
          key={char}
          type="button"
          tabIndex={-1}
          className={`emoji-choice${from + i === selected ? " emoji-choice-on" : ""}${char === current ? " emoji-choice-current" : ""}`}
          title={name}
          aria-label={name}
          onMouseMove={() => setSelected(from + i)}
          onClick={() => pick(char)}
        >
          {char}
        </button>
      ))}
    </div>
  );

  return (
    <div ref={boxRef} className="emoji-picker" role="dialog" aria-label={title} style={{ left: at.x, top: at.y }} onKeyDown={onKeyDown}>
      <div className="emoji-head">
        <span className="emoji-title" title={title}>{title}</span>
        {removable && (
          <button type="button" className="emoji-remove" onClick={() => pick(null)}>Remove</button>
        )}
      </div>
      <input
        autoFocus
        type="text"
        className="emoji-search"
        value={query}
        placeholder="Search emoji…"
        aria-label="Search emoji"
        onChange={(e) => { setQuery(e.target.value); setSelected(0); gridRef.current?.scrollTo(0, 0); }}
      />
      <div className="emoji-groups" role="tablist">
        {groups.map(({ name }, i) => (
          <button
            key={name}
            type="button"
            role="tab"
            tabIndex={-1}
            aria-selected={!searching && group === i}
            className={`emoji-group${!searching && group === i ? " emoji-group-active" : ""}`}
            title={name}
            aria-label={name}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { setQuery(""); setGroup(i); setSelected(0); gridRef.current?.scrollTo(0, 0); }}
          >
            {GROUP_ICONS[i]}
          </button>
        ))}
      </div>
      <div ref={gridRef} className="emoji-list" onMouseDown={(e) => e.preventDefault()}>
        {last.length > 0 && <div className="emoji-list-title">Used last</div>}
        {last.length > 0 && grid(last, 0)}
        {!searching && <div className="emoji-list-title">{groups[group]?.name}</div>}
        {grid(shown, last.length)}
        {searching && shown.length === 0 && groups.length > 0 && (
          <div className="emoji-none">No emoji found. The search knows English words.</div>
        )}
      </div>
    </div>
  );
}
