/**
 * Cut, Copy, Paste, Delete and Select All for a note's right-click menu
 * (issue 73). The keys (Ctrl+X, Ctrl+C, Ctrl+V, Ctrl+A) go through the
 * editor and the system as before; these are for the menu.
 */
import { selectAll } from "@codemirror/commands";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** The selected text, each selected range on its own line, as Ctrl+C copies it. */
export function selectedText(state: EditorState): string {
  return state.selection.ranges
    .filter((range) => !range.empty)
    .map((range) => state.sliceDoc(range.from, range.to))
    .join(state.lineBreak);
}

/** Put `text` on the clipboard. True when it got there. */
export async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Some engines refuse the clipboard to a page; a copy command still works there.
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    area.remove();
    return copied;
  }
}

/** Copy the selection, and with `cut` take it out of the note. True when it was copied. */
export async function copySelection(view: EditorView, cut: boolean): Promise<boolean> {
  const text = selectedText(view.state);
  if (!text) return false;
  const copied = await writeClipboard(text);
  // Only what reached the clipboard is cut, so nothing is lost if it did not.
  if (copied && cut && view.dom.isConnected && !view.state.readOnly) {
    view.dispatch(view.state.replaceSelection(""), { scrollIntoView: true, userEvent: "delete.cut" });
  }
  view.focus();
  return copied;
}

/** Take the selection out of the note without copying it. */
export function deleteSelection(view: EditorView): void {
  if (view.state.readOnly || view.state.selection.ranges.every((range) => range.empty)) return;
  view.dispatch(view.state.replaceSelection(""), { scrollIntoView: true, userEvent: "delete.selection" });
  view.focus();
}

/** Select the whole note. */
export function selectWholeNote(view: EditorView): void {
  selectAll(view);
  view.focus();
}

/**
 * Paste the clipboard's text where the cursor is: "pasted"; "picture" when
 * it holds a picture and no text (Ctrl+V pastes those); "empty" when it
 * holds nothing; "refused" when the system would not hand it to the app
 * this way (Ctrl+V still works then).
 *
 * On Linux the app reads the clipboard for the menu (`takeMenuPaste`, see
 * `src-tauri/src/clipboard.rs`): WebKitGTK hands the page only what was
 * copied in the app itself. Elsewhere the page asks the system.
 */
export async function pasteText(view: EditorView): Promise<"pasted" | "picture" | "refused" | "empty"> {
  let text: string | null = null;
  const fromApp = await window.electronAPI?.takeMenuPaste?.().catch(() => null);
  if (fromApp && "image" in fromApp) return "picture";
  if (fromApp) text = fromApp.text;
  if (text === null) {
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return "refused";
    }
  }
  if (!text) return "empty";
  if (!view.dom.isConnected || view.state.readOnly) return "refused";
  view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input.paste" });
  view.focus();
  return "pasted";
}
