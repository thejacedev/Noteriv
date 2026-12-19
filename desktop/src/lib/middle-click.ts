import type { MouseEvent } from "react";

/**
 * Mouse handlers for a button that opens a note in a new tab on a middle
 * click, whatever "Open notes in" says (issues 98, 102, 103). The press is
 * held back so the page does not start scrolling, and the app's paste guard
 * keeps the selected text from being pasted (see middle-click-paste.ts).
 */
export function middleClickOpens(open: () => void): {
  onMouseDown: (e: MouseEvent) => void;
  onMouseUp: (e: MouseEvent) => void;
} {
  return {
    onMouseDown: (e) => {
      if (e.button === 1) e.preventDefault();
    },
    onMouseUp: (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      open();
    },
  };
}
