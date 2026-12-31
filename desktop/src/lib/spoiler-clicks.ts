/**
 * The click that uncovers a spoiler (issue 158), everywhere a note is drawn:
 * Live, View, an embedded note, a card of a canvas, a slide.
 *
 * A spoiler that is covered takes the whole click. Nothing under it is
 * opened, and in Live the cursor does not go to the line, which would show
 * the text as it is written. Uncovered, it is text like any other. It is
 * covered again when it is drawn anew: when the note is opened again, or
 * when the cursor has been in its line.
 */
const COVERED = ".md-spoiler:not(.md-spoiler-shown)";

export function coveredSpoiler(target: EventTarget | null): Element | null {
  return (target as Partial<Element> | null)?.closest?.(COVERED) ?? null;
}

function uncover(spoiler: Element) {
  spoiler.classList.add("md-spoiler-shown");
  spoiler.removeAttribute("title");
}

/** Starts taking the clicks in a window. Returns the call that stops it. */
export function takeSpoilerClicks(target: Window): () => void {
  // The window hears a click before the document, where the clicks on links are taken.
  let pressed: Element | null = null;
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const press = (event: MouseEvent) => {
    pressed = event.button === 0 && !event.shiftKey ? coveredSpoiler(event.target) : null;
    if (pressed) stop(event);
  };
  const click = (event: MouseEvent) => {
    const spoiler = pressed;
    pressed = null;
    if (!spoiler) return;
    stop(event);
    // Let go somewhere else: not a click on it.
    if (spoiler.contains(event.target as Node)) uncover(spoiler);
  };
  target.addEventListener("mousedown", press, true);
  target.addEventListener("click", click, true);
  return () => {
    target.removeEventListener("mousedown", press, true);
    target.removeEventListener("click", click, true);
  };
}
