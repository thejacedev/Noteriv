/** The vault's fonts for components and editors: see `vault-fonts.ts` and `note-font.ts`. */
import { useEffect, useMemo, useSyncExternalStore, type CSSProperties } from "react";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import { noteFontStyle, noteFonts } from "./note-font";
import { noVaultFonts, onFontsChange, readVaultFonts, vaultFonts, wantFonts, type FontsShown } from "./vault-fonts";

/** The fonts of the open vault, as they are now. */
export function useVaultFonts(): FontsShown {
  return useSyncExternalStore(onFontsChange, vaultFonts, noVaultFonts);
}

/**
 * Uses the fonts of a vault in this window. The folder is looked at again when
 * the window gets the focus, as it does after files were copied into it.
 */
export function useFontsOf(vaultPath: string | null | undefined) {
  useEffect(() => {
    const read = () => void readVaultFonts(vaultPath ?? null);
    read();
    if (!vaultPath) return;
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [vaultPath]);
}

/** The style that shows a note in the font it names, which is loaded for it. */
export function useNoteFont(content: string | null | undefined): CSSProperties | undefined {
  // The same style while the note's fonts are the same, however much is typed.
  const names = noteFonts(content ?? "").join("\n");
  const style = useMemo(() => noteFontStyle(content ?? ""), [names]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (names) wantFonts(names.split("\n"));
  }, [names]);
  return style;
}

/**
 * Has an editor measure its text again when a font has come or gone. It takes
 * the size of a letter once and works out from it where a click or the cursor
 * goes; it does this itself for the fonts there are when it is made.
 */
export function measureWithFonts() {
  return ViewPlugin.define((view: EditorView) => {
    const measure = () => {
      const state = (view as unknown as { viewState?: { mustMeasureContent?: boolean | "refresh" } }).viewState;
      if (state && "mustMeasureContent" in state) state.mustMeasureContent = "refresh";
      view.requestMeasure();
    };
    // The page has the new font only once it was laid out with it.
    const stop = onFontsChange(() => requestAnimationFrame(() => requestAnimationFrame(measure)));
    return { destroy: stop };
  });
}
