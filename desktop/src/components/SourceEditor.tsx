"use client";

import { useEffect, useLayoutEffect, useRef, useCallback, useState } from "react";
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from "@codemirror/view";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { LanguageDescription, syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { search, searchKeymap } from "@codemirror/search";
import { replaceDocument } from "@/lib/replace-document";
import { tags } from "@lezer/highlight";
import { wikilinkAutocompletion } from "@/lib/wikilink-completion";
import { notePathFacet, notePathSetting } from "@/lib/note-path";
import { tabSizeSetting } from "@/lib/indent-setting";
import { measureWithFonts } from "@/lib/use-fonts";
import { textDirection } from "@/lib/direction-setting";
import { appShortcuts, vimSetting } from "@/lib/vim-mode";
import { selectionToolbar } from "./markdown/selection-toolbar";
import { checkboxSync } from "@/lib/checkbox-sync";
import { folding, multipleCursors } from "@/lib/editor-extensions";
import { imagePaste, listenForImageDrops, type ImageTarget } from "@/lib/editor-images";
import { foldedImageData } from "@/lib/image-data-fold";
import { followCursorLine, type LinePosition } from "@/lib/line-position";
import type { ReadingPlaces } from "@/lib/reading-place";

const sourceHighlight = HighlightStyle.define([
  { tag: tags.heading1, color: "var(--accent)", fontWeight: "bold", fontSize: "1.2em" },
  { tag: tags.heading2, color: "var(--mauve)", fontWeight: "bold", fontSize: "1.1em" },
  { tag: tags.heading3, color: "var(--green)", fontWeight: "bold" },
  { tag: tags.strong, fontWeight: "bold" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.monospace, color: "var(--mauve)" },
  { tag: tags.link, color: "var(--accent)" },
  { tag: tags.url, color: "var(--accent)", opacity: "0.7" },
  { tag: tags.quote, color: "var(--text-secondary)" },
  { tag: tags.meta, color: "var(--text-muted)" },
]);

const htmlHighlight = HighlightStyle.define([
  { tag: [tags.tagName, tags.angleBracket], color: "var(--accent)" },
  { tag: [tags.attributeName, tags.propertyName], color: "var(--yellow)" },
  { tag: [tags.attributeValue, tags.string], color: "var(--green)" },
  { tag: [tags.keyword, tags.className], color: "var(--mauve)" },
  { tag: [tags.number, tags.bool, tags.unit, tags.color], color: "var(--red)" },
  { tag: [tags.comment, tags.meta], color: "var(--text-muted)" },
]);

const sourceTheme = EditorView.theme({
  "&": { height: "100%", background: "var(--bg-primary)", color: "var(--text-primary)", fontSize: "var(--editor-font-size, 15px)" },
  ".cm-scroller": {
    fontFamily: "var(--editor-font, 'JetBrains Mono', 'Fira Code', monospace)",
    lineHeight: "var(--editor-line-height, 1.7)",
    padding: "1rem",
    overflow: "auto",
  },
  ".cm-content": { caretColor: "var(--accent)" },
  ".cm-cursor": { borderLeftColor: "var(--accent) !important", borderLeftWidth: "2px !important" },
  ".cm-activeLine": { background: "color-mix(in srgb, var(--bg-tertiary) 30%, transparent) !important" },
  ".cm-selectionBackground": { background: "color-mix(in srgb, var(--accent) 20%, transparent) !important" },
  "&.cm-focused .cm-selectionBackground": { background: "color-mix(in srgb, var(--accent) 30%, transparent) !important" },
  ".cm-gutters": { background: "transparent !important", border: "none !important", color: "var(--text-muted)" },
  ".cm-activeLineGutter": { background: "transparent !important", color: "var(--text-secondary)" },
});

interface SourceEditorProps {
  content: string;
  onChange: (value: string) => void;
  onViewReady?: (view: EditorView) => void;
  vaultPath?: string;
  /** The full path of the note being edited: a link in it can be a path from its folder. */
  notePath?: string;
  /** Told which line the cursor is on, for the outline. */
  position?: LinePosition;
  /** Where the reader was in each open tab, for an editor that shows one after another. */
  places?: ReadingPlaces;
  /** Ties its scrolling to another view of the note. Not to change while it is open. */
  scrollLink?: Extension;
  /** An HTML file is shown as HTML, without what only a note has (issue 119). Not to change while it is open. */
  language?: "markdown" | "html";
  className?: string;
}

export default function SourceEditor({ content, onChange, onViewReady, vaultPath, notePath, position, places, scrollLink, language = "markdown", className = "" }: SourceEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const historyConfig = useRef(new Compartment());
  const [noteSetting] = useState(() => notePathSetting(notePath));
  const onChangeRef = useRef(onChange);
  const vaultPathRef = useRef(vaultPath);
  const notePathRef = useRef(notePath);
  const [isDragOver, setIsDragOver] = useState(false);
  // Where a pasted or dropped picture goes: asked for when it arrives, since
  // the same editor shows whichever note's tab is in front. Nothing is drawn
  // here, so the cursor stays right behind the link.
  const [imageTarget] = useState<ImageTarget>(() => ({
    vaultPath: () => vaultPathRef.current,
    notePath: () => notePathRef.current,
    ownLine: false,
  }));

  const isHtml = language === "html";

  useEffect(() => { onChangeRef.current = onChange; });
  useEffect(() => { vaultPathRef.current = vaultPath; }, [vaultPath]);
  useEffect(() => { notePathRef.current = notePath; }, [notePath]);

  const createEditor = useCallback(() => {
    if (!editorRef.current) return;
    if (viewRef.current) viewRef.current.destroy();

    const languageConfig = new Compartment();
    const state = EditorState.create({
      doc: content,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        drawSelection(),
        multipleCursors(),
        closeBrackets(),
        historyConfig.current.of(history()),
        noteSetting.extension,
        tabSizeSetting(),
        measureWithFonts(),
        vimSetting(),
        isHtml ? [] : [
          checkboxSync(),
          textDirection(),
          selectionToolbar(),
          ...(vaultPath ? [wikilinkAutocompletion(vaultPath)] : []),
        ],
        languageConfig.of(isHtml ? [] : markdown({ base: markdownLanguage, codeLanguages: languages })),
        folding("gutter"),
        syntaxHighlighting(isHtml ? htmlHighlight : sourceHighlight),
        sourceTheme,
        search({ top: true }),
        isHtml ? [] : [imagePaste(imageTarget), foldedImageData()],
        position ? followCursorLine(position) : [],
        scrollLink ?? [],
        appShortcuts(),
        keymap.of([...searchKeymap, ...defaultKeymap, ...historyKeymap, ...closeBracketsKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current(update.state.doc.toString());
        }),
        EditorView.lineWrapping,
      ],
    });

    viewRef.current = new EditorView({ state, parent: editorRef.current });
    places?.open(viewRef.current, notePath ?? "");
    onViewReady?.(viewRef.current);

    // The HTML grammar is loaded when it is first needed.
    if (isHtml) {
      const view = viewRef.current;
      void LanguageDescription.matchLanguageName(languages, "html")?.load().then((html) => {
        if (viewRef.current === view) view.dispatch({ effects: languageConfig.reconfigure(html) });
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    createEditor();
    return () => { viewRef.current?.destroy(); };
  }, [createEditor]);

  // Before the element is gone from the page: without it there is no telling where it was scrolled to.
  useLayoutEffect(() => () => {
    if (viewRef.current) places?.leave(viewRef.current, viewRef.current.state.facet(notePathFacet));
  }, [places]);

  // The same view shows whichever note's tab is in front. It is told which
  // one last, so until then it still has the last one's path.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const shown = view.state.facet(notePathFacet);
    const next = notePath ?? "";
    const anotherNote = shown !== next && !places?.isRenamed(shown, next);
    if (anotherNote) places?.leave(view, shown);
    if (view.state.doc.toString() !== content) replaceDocument(view, historyConfig.current, content, anotherNote);
    noteSetting.set(view, notePath);
    if (anotherNote) places?.arrive(view, next);
  }, [content, noteSetting, notePath, places]);

  // A picture dragged in from outside the app is saved in the attachment
  // folder and linked where it is dropped.
  useEffect(() => {
    const container = editorRef.current;
    if (!container || isHtml) return;
    return listenForImageDrops(container, () => viewRef.current, imageTarget, setIsDragOver);
  }, [imageTarget, isHtml]);

  return (
    <div
      ref={editorRef}
      data-note-path={notePath}
      className={`h-full overflow-hidden ${className}${isDragOver ? " editor-drop-active" : ""}`}
    />
  );
}
