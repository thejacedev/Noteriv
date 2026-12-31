"use client";

import { useEffect, useLayoutEffect, useRef, useCallback, useState } from "react";
import { EditorView, keymap } from "@codemirror/view";
import { selectAll } from "@codemirror/commands";
import { Annotation, EditorState, type Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { syntaxHighlighting } from "@codemirror/language";
import {
  liveMarkdownPlugin,
  markdownRenderTheme,
  mdHighlightStyle,
  editorTheme,
  renderAllLines,
  mathExtension,
} from "./markdown";
import { folding } from "@/lib/editor-extensions";
import { notePathFacet, notePathSetting } from "@/lib/note-path";
import { changeBetween } from "@/lib/replace-document";
import { tabSizeSetting } from "@/lib/indent-setting";
import { measureWithFonts } from "@/lib/use-fonts";
import { textDirection } from "@/lib/direction-setting";
import { checkboxSync } from "@/lib/checkbox-sync";
import { readingSelectionExtension } from "@/lib/reading-selection";
import { handleRoom } from "@/lib/block-drag";
import { followScrolledLine, type LinePosition } from "@/lib/line-position";
import type { ReadingPlaces } from "@/lib/reading-place";

/** Marks a change that only brings the view up to date with `content`. */
const fromContent = Annotation.define<boolean>();

interface ReadOnlyViewProps {
  content: string;
  /** A change made in the view, such as a ticked checkbox, with the text it was made in. */
  onChange?: (content: string, before: string) => void;
  /** Called with the view once it exists, so the page can scroll it to a link target. */
  onViewReady?: (view: EditorView) => void;
  /** The full path of the note being shown: a link in it can be a path from its folder. */
  notePath?: string;
  /** Told which line is at the top of the screen, for the outline. */
  position?: LinePosition;
  /** Where the reader was in each open tab, for an editor that shows one after another. */
  places?: ReadingPlaces;
  /** Ties its scrolling to another view of the note. Not to change while it is open. */
  scrollLink?: Extension;
  className?: string;
}

export default function ReadOnlyView({ content, onChange, onViewReady, notePath, position, places, scrollLink, className = "" }: ReadOnlyViewProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [noteSetting] = useState(() => notePathSetting(notePath));

  const createEditor = useCallback(() => {
    if (!editorRef.current) return;
    if (viewRef.current) viewRef.current.destroy();

    const extensions = [
      noteSetting.extension,
      tabSizeSetting(),
      measureWithFonts(),
      checkboxSync(),
      textDirection(),
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      folding(),
      syntaxHighlighting(mdHighlightStyle),
      editorTheme,
      EditorView.editorAttributes.of({ class: "cm-prose" }),
      markdownRenderTheme,
      liveMarkdownPlugin,
      mathExtension(),

      renderAllLines.of(true),
      EditorView.lineWrapping,
      EditorView.editable.of(false),
      // Nothing can be typed here, but it takes the focus: without that the
      // view's selection never reaches the page, so Select All would show
      // nothing (issue 108).
      EditorView.contentAttributes.of({ tabindex: "0" }),
      keymap.of([{ key: "Mod-a", run: selectAll, preventDefault: true }]),
      readingSelectionExtension(),
      position ? followScrolledLine(position) : [],
      scrollLink ?? [],
      handleRoom(),
      EditorView.theme({
        "&.cm-focused": { outline: "none" },
        ".cm-content:focus": { outline: "none" },
        ".cm-cursor": { display: "none !important" },
        ".cm-activeLine": { background: "transparent !important" },
        ".cm-content": { cursor: "text" },
        // Comments are for the writer; a reader does not see them.
        ".md-comment": { display: "none" },
        ".md-comment-line": { display: "none" },
        // Properties are shown as values above the note, not as YAML in it.
        ".md-frontmatter-line": { display: "none" },
      }),
    ];

    // Allow dispatches (for checkbox toggling) but forward changes via onChange
    // Do NOT use EditorState.readOnly so widgets can dispatch changes
    if (onChangeRef.current) {
      extensions.push(
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || update.transactions.some((tr) => tr.annotation(fromContent))) return;
          onChangeRef.current?.(update.state.doc.toString(), update.startState.doc.toString());
        })
      );
    } else {
      extensions.push(EditorState.readOnly.of(true));
      // A checkbox in the text goes around that. Ticked here it would look
      // ticked in the note, which nobody told.
      extensions.push(EditorState.changeFilter.of((tr) => tr.annotation(fromContent) === true));
    }

    const state = EditorState.create({
      doc: content,
      extensions,
    });

    viewRef.current = new EditorView({ state, parent: editorRef.current });
    // WebKit scrolls what takes the focus into place, so the first click would
    // move the note by its top margin. CodeMirror no longer asks it not to there.
    const { contentDOM } = viewRef.current;
    contentDOM.focus = () => HTMLElement.prototype.focus.call(contentDOM, { preventScroll: true });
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
    const current = view.state.doc.toString();
    if (current !== content) {
      // In the same note only what differs is drawn anew: in the Split view
      // this runs with every letter typed on the other side.
      view.dispatch({
        changes: (!anotherNote && changeBetween(current, content)) || { from: 0, to: view.state.doc.length, insert: content },
        annotations: fromContent.of(true),
      });
    }
    noteSetting.set(view, notePath);
    if (anotherNote) places?.arrive(view, next);
  }, [content, noteSetting, notePath, places]);

  // Wiki link click handling is done in page.tsx

  return (
    <div ref={editorRef} data-note-path={notePath} className={`h-full overflow-hidden ${className}`} />
  );
}
