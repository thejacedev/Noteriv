import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * For a list that opens over the note and takes the keyboard, such as Quick
 * Open. The returned call, made when it closes, gives the keyboard back to
 * what had it before, so that typing goes on in the note.
 */
export function useReturnFocus(): () => void {
  const before = useRef<Element | null>(null);
  // Before the effect in which the list moves the keyboard to its own box.
  useLayoutEffect(() => {
    before.current = document.activeElement;
  }, []);
  return useCallback(() => {
    // Once the list is gone, and unless something else asked for the keyboard.
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      if (before.current instanceof HTMLElement && before.current.isConnected) before.current.focus({ preventScroll: true });
    });
  }, []);
}
