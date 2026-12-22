"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { LinePosition } from "@/lib/line-position";
import { headingAt, outlineHeadings } from "@/lib/outline";

interface OutlinePanelProps {
  /** The open note's text, or a line that says why there is no outline to show. */
  note: { content: string } | { notice: string };
  /** Where in the note the reader is. The heading it is under is marked (issue 118). */
  position: LinePosition;
  onHeadingClick: (line: number) => void;
  onClose: () => void;
}

export default function OutlinePanel({ note, position, onHeadingClick, onClose }: OutlinePanelProps) {
  const content = "content" in note ? note.content : null;
  const headings = useMemo(() => (content === null ? [] : outlineHeadings(content)), [content]);
  const line = useSyncExternalStore(position.subscribe, position.get, () => null);
  const current = headingAt(headings, line);
  const currentRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const minLevel = headings.length > 0 ? Math.min(...headings.map((h) => h.level)) : 1;

  return (
    <div className="outline-panel">
      <div className="outline-header">
        <span className="outline-title">Outline</span>
        <button onClick={onClose} className="outline-close" title="Close">
          <svg width="12" height="12" viewBox="0 0 12 12">
            <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="outline-list">
        {"notice" in note ? (
          <div className="outline-empty">{note.notice}</div>
        ) : headings.length === 0 ? (
          <div className="outline-empty">No headings found</div>
        ) : (
          headings.map((h, i) => (
            <button
              key={i}
              ref={i === current ? currentRef : undefined}
              className={`outline-item outline-h${h.level}${i === current ? " outline-current" : ""}`}
              style={{ paddingLeft: `${(h.level - minLevel) * 16 + 12}px` }}
              aria-current={i === current ? "location" : undefined}
              onClick={() => onHeadingClick(h.line)}
            >
              <span className="outline-level">H{h.level}</span>
              <span className="outline-text">{h.text}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
