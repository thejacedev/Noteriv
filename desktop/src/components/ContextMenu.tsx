"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { shownMenuItems, type ContextMenuItem } from "@/lib/menu-items";

export type { ContextMenuItem } from "@/lib/menu-items";

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

/** How long a submenu stays open once the pointer has left it for another row: long enough to cut the corner on the way to it. */
const SUBMENU_LINGER_MS = 180;

export default function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => shownMenuItems(items), [items]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  useEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    if (rect.right > window.innerWidth) menuRef.current.style.left = `${window.innerWidth - rect.width - 8}px`;
    if (rect.bottom > window.innerHeight) menuRef.current.style.top = `${window.innerHeight - rect.height - 8}px`;
  }, [x, y]);

  // Nothing to choose, so nothing is drawn (issue 120).
  if (shown.length === 0) return null;

  return (
    <div
      ref={menuRef}
      className="ctx-menu"
      style={{ left: x, top: y }}
    >
      <MenuRows items={shown} onClose={onClose} />
    </div>
  );
}

function MenuRows({ items, onClose }: { items: ContextMenuItem[]; onClose: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const linger = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stay = useCallback(() => {
    if (linger.current) clearTimeout(linger.current);
    linger.current = null;
  }, []);
  useEffect(() => stay, [stay]);

  return items.map((item, i) => {
    if (item.separator) return <div key={i} className="ctx-sep" />;
    if (item.items) {
      return (
        <SubmenuRow
          key={i}
          item={item}
          open={open === i}
          onOpen={() => { stay(); setOpen(i); }}
          onShut={() => { stay(); setOpen(null); }}
          onClose={onClose}
        />
      );
    }
    return (
      <button
        key={i}
        disabled={item.disabled}
        onMouseEnter={() => {
          if (open === null) return;
          stay();
          linger.current = setTimeout(() => setOpen(null), SUBMENU_LINGER_MS);
        }}
        onClick={() => { if (item.disabled) return; item.onClick(); onClose(); }}
        className={`ctx-item ${item.danger ? "ctx-danger" : ""}${item.disabled ? " ctx-disabled" : ""}`}
      >
        <span>{item.label}</span>
        {item.shortcut && <span className="ctx-shortcut">{item.shortcut}</span>}
      </button>
    );
  });
}

interface SubmenuRowProps {
  item: ContextMenuItem;
  open: boolean;
  onOpen: () => void;
  onShut: () => void;
  onClose: () => void;
}

/** A row with a menu of its own beside it: opened by the pointer, a click, or the right arrow key. */
function SubmenuRow({ item, open, onOpen, onShut, onClose }: SubmenuRowProps) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const byKey = useRef(false);

  // To the right of its row and level with it, unless the window ends there.
  useLayoutEffect(() => {
    const sub = subRef.current;
    if (!open || !sub) return;
    // It is measured again when its rows change: those of a long one can arrive after it is open.
    sub.style.top = "";
    const rect = sub.getBoundingClientRect();
    if (rect.right > window.innerWidth) sub.classList.add("ctx-submenu-left");
    if (rect.bottom > window.innerHeight - 8) sub.style.top = `${window.innerHeight - 8 - rect.bottom - 5}px`;
    if (byKey.current) sub.querySelector("button")?.focus();
    byKey.current = false;
  }, [open, item.items?.length]);

  return (
    <div
      className="ctx-sub"
      onMouseEnter={onOpen}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && !open) {
          e.preventDefault();
          byKey.current = true;
          onOpen();
        } else if (e.key === "ArrowLeft" && open) {
          e.preventDefault();
          e.stopPropagation();
          onShut();
          rowRef.current?.focus();
        }
      }}
    >
      <button
        ref={rowRef}
        aria-haspopup="menu"
        aria-expanded={open}
        // The pointer has opened it already, so a click must not close it again.
        // Enter and Space click too, without a pointer: those go into it.
        onClick={(e) => { byKey.current = e.detail === 0; onOpen(); }}
        className={`ctx-item${open ? " ctx-item-open" : ""}`}
      >
        <span>{item.label}</span>
        <svg className="ctx-sub-arrow" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M3.5 2L7 5L3.5 8" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div ref={subRef} className={`ctx-menu ctx-submenu${item.long ? " ctx-submenu-long" : ""}`}>
          <MenuRows items={item.items ?? []} onClose={onClose} />
        </div>
      )}
    </div>
  );
}
