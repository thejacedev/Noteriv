"use client";

import { useMemo, useSyncExternalStore } from "react";
import { directionMatters, defaultDirection, noteDirection, onDefaultDirectionChange } from "@/lib/text-direction";

/** The direction the open note's text runs in, where a click turns it around (issue 145). Not there for a note it says nothing about. */
export default function TextDirectionButton({ content, onToggle }: { content: string; onToggle: () => void }) {
  const fallback = useSyncExternalStore(onDefaultDirectionChange, defaultDirection, () => "ltr" as const);
  const shown = useMemo(
    () => (directionMatters(content, fallback) ? noteDirection(content, fallback) : null),
    [content, fallback]
  );
  if (!shown) return null;
  const name = shown === "rtl" ? "right to left" : "left to right";
  return (
    <button
      className="cursor-pointer hover:text-[var(--text-secondary)]"
      onClick={onToggle}
      title={`Text direction: ${name}. Click to change it for this note.`}
      aria-label={`Text direction: ${name}`}
    >
      {shown.toUpperCase()}
    </button>
  );
}
