"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { noteTitleOf } from "@/lib/file-path";

interface DocumentTitleProps {
  filePath: string;
  onRename: (newName: string) => void;
  /** The emoji in the note's `icon` property (issue 111). Beside the name, never part of it. */
  icon?: string | null;
  /** Asks for another icon, at a point on screen (issue 177). */
  onIconClick?: (at: { x: number; y: number }) => void;
  /** The colour in the note's `color` property, which its name has (issue 116). */
  color?: string | null;
  /** The direction the note's text runs in: its name starts on the same side. */
  dir?: "ltr" | "rtl";
}

export default function DocumentTitle({ filePath, onRename, icon = null, onIconClick, color = null, dir }: DocumentTitleProps) {
  const displayName = noteTitleOf(filePath);

  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(displayName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setEditValue(displayName);
    setEditing(false);
  }, [filePath, displayName]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const submit = useCallback(() => {
    const trimmed = editValue.trim();
    if (!trimmed || trimmed === displayName) {
      setEditValue(displayName);
      setEditing(false);
      return;
    }
    onRename(trimmed);
    setEditing(false);
  }, [editValue, displayName, onRename]);

  if (editing) {
    return (
      <div className="doc-title-bar" dir={dir}>
        {icon && <span className="doc-title-icon" aria-hidden="true">{icon}</span>}
        <input
          ref={inputRef}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") {
              setEditValue(displayName);
              setEditing(false);
            }
          }}
          onBlur={submit}
          className="doc-title-input"
        />
      </div>
    );
  }

  return (
    <div className="doc-title-bar" dir={dir}>
      {icon && (
        <button
          type="button"
          className="doc-title-icon doc-title-icon-button"
          title="Change icon"
          aria-label="Change icon"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            onIconClick?.({ x: box.left, y: box.bottom + 6 });
          }}
        >
          {icon}
        </button>
      )}
      <span
        onClick={() => setEditing(true)}
        className="doc-title-text"
        style={color ? { color } : undefined}
        title={filePath}
      >
        {displayName}
      </span>
    </div>
  );
}
