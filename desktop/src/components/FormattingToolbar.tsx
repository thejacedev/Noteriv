"use client";

import { Fragment } from "react";

import type { HotkeyAction } from "@/lib/hotkeys";

interface FormattingToolbarProps {
  onAction: (action: HotkeyAction) => void;
  /** Opens the menu of highlight colors at a point on screen. */
  onHighlightColor?: (at: { left: number; top: number }) => void;
}

const actions: { action: HotkeyAction; label: string; shortcut?: string; content: string; className?: string }[] = [
  { action: "toggleBold", label: "Bold", content: "B", className: "formatting-toolbar-bold" },
  { action: "toggleItalic", label: "Italic", shortcut: "Ctrl+I", content: "I", className: "formatting-toolbar-italic" },
  { action: "toggleStrikethrough", label: "Strikethrough", content: "S", className: "formatting-toolbar-strike" },
  { action: "toggleCode", label: "Inline code", shortcut: "Ctrl+`", content: "<>" },
  { action: "insertLink", label: "Insert link", shortcut: "Ctrl+K", content: "Link" },
  { action: "insertImage", label: "Insert image", content: "Image" },
  { action: "insertBlockquote", label: "Blockquote", content: "Quote" },
  { action: "insertCodeBlock", label: "Code block", content: "Code" },
  { action: "insertTaskList", label: "Task list", content: "Task" },
  { action: "insertTable", label: "Insert table", content: "Table" },
  { action: "insertHorizontalRule", label: "Horizontal rule", content: "Rule" },
];

export default function FormattingToolbar({ onAction, onHighlightColor }: FormattingToolbarProps) {
  return (
    <div className="formatting-toolbar" aria-label="Formatting toolbar">
      {actions.map(({ action, label, shortcut, content, className }) => (
        <Fragment key={action}>
          <button
            type="button"
            className={`formatting-toolbar-button ${className || ""}`}
            title={shortcut ? `${label} (${shortcut})` : label}
            aria-label={label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onAction(action)}
          >
            {content}
          </button>
          {action === "toggleStrikethrough" && onHighlightColor && (
            // Opens the colors: Default, Red, Orange, Yellow, Green, Blue, Purple.
            <button
              type="button"
              className="formatting-toolbar-button formatting-toolbar-highlight"
              title="Highlight"
              aria-label="Highlight"
              aria-haspopup="menu"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                onHighlightColor({ left: rect.left, top: rect.bottom + 4 });
              }}
            >
              <mark>H</mark>
            </button>
          )}
        </Fragment>
      ))}
    </div>
  );
}
