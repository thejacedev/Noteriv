import { useEffect, useRef, type RefObject } from "react";

/**
 * The keys of a small dialog with fields: Enter submits it, Escape leaves it,
 * and Tab stays inside. On a button Enter presses it, but not on a switch:
 * that is turned with Space or a click, and Enter after it submits. The keys
 * are taken ahead of everything else that listens for them, so that no
 * shortcut of the app runs behind the dialog.
 */
export function useDialogKeys(dialog: RefObject<HTMLElement | null>, submit: () => void, cancel: () => void): void {
  const actions = useRef({ submit, cancel });
  useEffect(() => {
    actions.current = { submit, cancel };
  });

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      // An input method uses these keys itself while a word is being put together.
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        actions.current.cancel();
      } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement && e.target.getAttribute("role") !== "switch")) {
        e.preventDefault();
        actions.current.submit();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const stops = Array.from(dialog.current?.querySelectorAll<HTMLElement>("input, button:not(:disabled)") ?? []);
        if (stops.length === 0) return;
        const at = stops.indexOf(document.activeElement as HTMLElement);
        stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
      }
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [dialog]);
}
