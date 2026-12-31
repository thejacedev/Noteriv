"use client";

import { useEffect, useLayoutEffect, useRef, useCallback, useState } from "react";
import { EditorView, highlightActiveLine, keymap, drawSelection } from "@codemirror/view";
import { Compartment, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { syntaxHighlighting } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { search, searchKeymap } from "@codemirror/search";
import { replaceDocument } from "@/lib/replace-document";
import {
  liveMarkdownPlugin,
  markdownRenderTheme,
  mdHighlightStyle,
  editorTheme,
  mathExtension,
} from "./markdown";
import { wikilinkAutocompletion } from "@/lib/wikilink-completion";
import { highlightSwatch } from "./markdown/highlight-swatch";
import { notePathFacet, notePathSetting } from "@/lib/note-path";
import { tabSizeSetting } from "@/lib/indent-setting";
import { measureWithFonts } from "@/lib/use-fonts";
import { textDirection } from "@/lib/direction-setting";
import { appShortcuts, vimSetting } from "@/lib/vim-mode";
import { checkboxSync } from "@/lib/checkbox-sync";
import { blockDragging } from "@/lib/block-drag";
import { selectionToolbar } from "./markdown/selection-toolbar";
import { setEditorViewForImages } from "./markdown/renderers/images";
import { folding, multipleCursors } from "@/lib/editor-extensions";
import { imagePaste, listenForImageDrops, type ImageTarget } from "@/lib/editor-images";
import { foldedImageData } from "@/lib/image-data-fold";
import { followCursorLine, type LinePosition } from "@/lib/line-position";
import { hiddenProperties, startBelowProperties } from "@/lib/hidden-properties";
import type { ReadingPlaces } from "@/lib/reading-place";

interface EditorProps {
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
  /** Leave the YAML at the top out: its values are shown beside the editor (issue 122). Not to change while it is open. */
  hideProperties?: boolean;
  className?: string;
  focusMode?: boolean;
}

export default function Editor({ content, onChange, onViewReady, vaultPath, notePath, position, places, hideProperties = false, className = "", focusMode = false }: EditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const historyConfig = useRef(new Compartment());
  const focusLine = useRef(new Compartment());
  const [noteSetting] = useState(() => notePathSetting(notePath));
  const onChangeRef = useRef(onChange);
  const vaultPathRef = useRef(vaultPath);
  const notePathRef = useRef(notePath);
  const [isDragOver, setIsDragOver] = useState(false);
  // Where a pasted or dropped picture goes: asked for when it arrives, since
  // the same editor shows whichever note's tab is in front.
  const [imageTarget] = useState<ImageTarget>(() => ({
    vaultPath: () => vaultPathRef.current,
    notePath: () => notePathRef.current,
    ownLine: true,
  }));

  useEffect(() => { onChangeRef.current = onChange; });
  useEffect(() => { vaultPathRef.current = vaultPath; }, [vaultPath]);
  useEffect(() => { notePathRef.current = notePath; }, [notePath]);

  const createEditor = useCallback(() => {
    if (!editorRef.current) return;
    if (viewRef.current) viewRef.current.destroy();

    const opened = EditorState.create({
      doc: content,
      extensions: [
        drawSelection(),
        multipleCursors(),
        closeBrackets(),
        historyConfig.current.of(history()),
        noteSetting.extension,
        tabSizeSetting(),
        measureWithFonts(),
        vimSetting(),
        checkboxSync(),
        blockDragging(),
        selectionToolbar(),
        textDirection(),
        ...(vaultPath ? [wikilinkAutocompletion(vaultPath)] : []),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        hideProperties ? hiddenProperties() : [],
        // Where the YAML is shown, it starts folded: the properties are edited as values above the note.
        folding("inline", { foldProperties: true }),
        syntaxHighlighting(mdHighlightStyle),
        editorTheme,
        // Note text is set in the text font (globals.css); Source mode is not.
        EditorView.editorAttributes.of({ class: "cm-prose" }),
        markdownRenderTheme,
        liveMarkdownPlugin,
        highlightSwatch,
        mathExtension(),
        search({ top: true }),
        imagePaste(imageTarget),
        foldedImageData(),
        position ? followCursorLine(position) : [],
        appShortcuts(),
        keymap.of([
          ...searchKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...closeBracketsKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        EditorView.lineWrapping,
        focusLine.current.of(editorRef.current.classList.contains("editor-focus-mode") ? highlightActiveLine() : []),
      ],
    });

    viewRef.current = new EditorView({ state: startBelowProperties(opened), parent: editorRef.current });
    setEditorViewForImages(viewRef.current);
    places?.open(viewRef.current, notePath ?? "");
    onViewReady?.(viewRef.current);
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

  // Focus mode fades every line but the one with the cursor, so that line has
  // to be marked.
  useEffect(() => {
    if (!editorRef.current) return;
    editorRef.current.classList.toggle("editor-focus-mode", focusMode);
    viewRef.current?.dispatch({ effects: focusLine.current.reconfigure(focusMode ? highlightActiveLine() : []) });
  }, [focusMode]);

  // A picture dragged in from outside the app is saved in the attachment
  // folder and linked where it is dropped.
  useEffect(() => {
    const container = editorRef.current;
    if (!container) return;
    return listenForImageDrops(container, () => viewRef.current, imageTarget, setIsDragOver);
  }, [imageTarget]);

  return (
    <div
      ref={editorRef}
      data-note-path={notePath}
      className={`h-full overflow-hidden ${className}${isDragOver ? " editor-drop-active" : ""}`}
    />
  );
}
