"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import Editor from "@/components/Editor";
import { isBoardContent } from "@/lib/board-utils";
import { dateStampOf, takesDateProperties, withModifiedProperty, type ModifiedProperty } from "@/lib/date-properties";
import { propertiesAdded } from "@/lib/editor-extensions";
import { hasProperties } from "@/lib/frontmatter-block";
import { changeBetween } from "@/lib/replace-document";
import { applySettings, mergeSettings } from "@/lib/settings";
import { useFontsOf, useNoteFont } from "@/lib/use-fonts";
import { applyThemeById } from "@/lib/theme-utils";
import { vaultThemeFrom, withVaultTheme } from "@/lib/vault-theme-settings";
import { followSystemScheme, onSystemSchemeChange, systemScheme, themeToShow } from "@/lib/system-theme";
import { setVaultPrefs } from "@/lib/vault-prefs";
import { hashContent } from "@/lib/knowledge/knowledge-service";
import { sameText, withLineEndingsOf } from "@/lib/line-endings";
import { guardMiddleClickPaste } from "@/lib/middle-click-paste";
import { parseDestination, percentDecode } from "@/lib/link-resolve";
import { noteContaining } from "@/lib/note-path";
import { setVimCommands } from "@/lib/vim-store";
import { findAnchorLine, splitWikiTarget } from "@/lib/wiki-link-utils";
import VimMode from "@/components/VimMode";
import "@/styles/popout.css";

const NOTE = /\.(md|markdown)$/i;

/**
 * The "#Heading" or "#^block" of a link that stays in its note, or null for
 * any other link. `wikiTarget` is what a wiki link says, and `markdownDest`
 * the destination of a markdown link as it is written.
 */
function placeInNote(wikiTarget: string | null | undefined, markdownDest: string | null | undefined): string | null {
  if (wikiTarget) return wikiTarget.startsWith("#") ? wikiTarget : null;
  if (!markdownDest) return null;
  const { path, fragment } = parseDestination(markdownDest);
  return !path && fragment ? percentDecode(fragment) ?? fragment : null;
}

/**
 * One note in a window of its own. It is a small editor rather than the
 * whole app: it loads the note, saves what is typed a moment after typing
 * stops, and takes up changes made to the file elsewhere (in the main
 * window, by sync) as long as nothing here is waiting to be saved.
 */
export default function PopoutNote({ initialPath }: { initialPath: string }) {
  const [path, setPath] = useState(initialPath);
  const [vaultPath, setVaultPath] = useState<string | null>(null);
  // "Hide properties in notes" is set to always (issue 137): no folded YAML here either.
  const [hideProperties, setHideProperties] = useState(false);
  // The note as read and as typed, with the path it belongs to: text read
  // for one note is never shown, or saved, as another's.
  const [doc, setDoc] = useState<{ path: string; content: string; saved: string } | null>(null);
  const [problem, setProblem] = useState<{ path: string; text: string } | null>(null);
  // A save that was refused, until the user says which version to keep.
  const [stuck, setStuck] = useState<{ path: string; text: string } | null>(null);
  const content = doc?.path === path ? doc.content : null;
  const saved = doc?.path === path ? doc.saved : "";
  const contentRef = useRef<string | null>(null);
  const savedRef = useRef("");
  const stuckRef = useRef(false);
  useEffect(() => guardMiddleClickPaste(window), []);
  useEffect(() => {
    contentRef.current = content;
    savedRef.current = saved;
    stuckRef.current = stuck?.path === path;
  });
  const setContent = useCallback(
    (text: string) => setDoc((d) => (d && d.path === path ? { ...d, content: text } : d)),
    [path]
  );

  // "Fill in created and updated" (issue 69): a save here sets the date the
  // note was last changed, as a save in the main window does. Null while off.
  const dateStampRef = useRef<ModifiedProperty | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  /** What a save writes for the typed text. */
  const stampFor = useCallback(
    (typed: string, when: Date) =>
      dateStampRef.current && takesDateProperties(path) && !isBoardContent(typed)
        ? withModifiedProperty(typed, when, dateStampRef.current)
        : typed,
    [path]
  );
  /** After a save that set the property: the same line in the editor, left out of undo. */
  const showStamp = useCallback((when: Date) => {
    const view = viewRef.current;
    if (!view || !view.dom.isConnected || !dateStampRef.current) return;
    const current = view.state.doc.toString();
    const change = changeBetween(current, withModifiedProperty(current, when, dateStampRef.current));
    if (change) {
      view.dispatch({
        changes: change,
        annotations: [Transaction.addToHistory.of(false), propertiesAdded.of(!hasProperties(current))],
      });
    }
  }, []);

  // The look of the main window: its settings and theme.
  useEffect(() => {
    let cancelled = false;
    let stopFollowing: (() => void) | undefined;
    void (async () => {
      const api = window.electronAPI;
      if (!api) return;
      const stored = await api.loadSettings();
      const vault = await api.getActiveVault();
      // The vault's own theme (issue 94), as in the main window.
      const settings = withVaultTheme(mergeSettings(stored), vaultThemeFrom(stored, vault?.id));
      if (cancelled) return;
      applySettings(settings);
      dateStampRef.current = dateStampOf(settings);
      setHideProperties(settings.hideProperties === "always");
      setVaultPrefs({ excludedFiles: settings.excludedFiles, attachmentFolder: settings.attachmentFolder });
      setVaultPath(vault?.path ?? null);
      if (settings.followSystemTheme) {
        await followSystemScheme();
        if (cancelled) return;
        stopFollowing = onSystemSchemeChange((scheme) => {
          void applyThemeById(themeToShow(settings, scheme), vault?.path);
        });
      }
      await applyThemeById(themeToShow(settings, systemScheme()), vault?.path);
    })();
    return () => {
      cancelled = true;
      stopFollowing?.();
    };
  }, []);

  useFontsOf(vaultPath);
  const noteFont = useNoteFont(content);

  // Read the note, and again whenever the window moves to another one.
  useEffect(() => {
    let cancelled = false;
    window.electronAPI?.readFile(path).then((text) => {
      if (cancelled) return;
      if (text === null) setProblem({ path, text: "This note is no longer there." });
      else setDoc({ path, content: text, saved: text });
    });
    const name = path.split(/[\\/]/).pop()?.replace(NOTE, "") || "Note";
    document.title = `${name} - Noteriv`;
    // The window's own title bar is the system's, not the page's: it has to be told.
    const tauri = (window as unknown as {
      __TAURI__?: { window?: { getCurrentWindow?: () => { setTitle(title: string): Promise<void> } } };
    }).__TAURI__;
    void tauri?.window?.getCurrentWindow?.().setTitle(`${name} - Noteriv`).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [path]);

  // Save a moment after typing stops. The save is refused when the file is
  // no longer what this window read: another window, or a sync, wrote it in
  // the meantime, or it was moved or deleted. Saving then would overwrite
  // the other change, or bring a deleted note back, so it stops and asks.
  useEffect(() => {
    // Line endings do not make a change: the editor holds "\n" for a note
    // whose file has "\r\n", and the note is written with its file's own.
    if (content === null || sameText(content, saved) || stuck?.path === path) return;
    const timer = setTimeout(async () => {
      const when = new Date();
      const stamped = stampFor(content, when);
      const text = withLineEndingsOf(stamped, saved);
      const api = window.electronAPI;
      if (!api) return;
      const result = await api.writeFileGuarded(path, text, await hashContent(saved));
      if (result.status === "written") {
        if (stamped !== content) showStamp(when);
        setDoc((d) => (d && d.path === path ? { ...d, saved: text } : d));
      } else {
        setStuck({
          path,
          text:
            result.status === "conflict"
              ? "This note was changed somewhere else. What you typed here is not saved."
              : "This note could not be saved. It may have been moved or deleted.",
        });
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [content, saved, path, stuck, stampFor, showStamp]);

  // Take up a change made to the file elsewhere, unless something here is unsaved.
  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.hidden || contentRef.current === null || !sameText(contentRef.current, savedRef.current)) return;
      const text = await window.electronAPI?.readFile(path);
      if (text === undefined) return;
      if (text === null) {
        setProblem({ path, text: "This note is no longer there." });
        return;
      }
      if (sameText(contentRef.current, savedRef.current) && text !== savedRef.current) {
        setDoc((d) => (d && d.path === path && sameText(d.content, d.saved) ? { path, content: text, saved: text } : d));
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [path]);

  // The save waits a moment after typing stops. When the window loses the
  // user (they switch away, or close it) there may be no later moment, so
  // what is pending is saved at once, with the same check as any other save.
  useEffect(() => {
    const flush = () => {
      const typed = contentRef.current;
      const before = savedRef.current;
      if (typed === null || sameText(typed, before) || stuckRef.current) return;
      const when = new Date();
      const stamped = stampFor(typed, when);
      const text = withLineEndingsOf(stamped, before);
      void (async () => {
        const result = await window.electronAPI?.writeFileGuarded(path, text, await hashContent(before));
        if (result?.status === "written") {
          if (stamped !== typed) showStamp(when);
          setDoc((d) => (d && d.path === path ? { ...d, saved: text } : d));
        }
      })();
    };
    window.addEventListener("blur", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("blur", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [path, stampFor, showStamp]);

  // Closing this window (its own close, or the main window closing) waits for
  // what is still waiting to be saved (issue 79). A save that is refused keeps
  // the window open, with the note saying why, as any other refused save does.
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onWindowCloseRequested || !api.windowCloseNow) return;
    let closing = false;
    return api.onWindowCloseRequested(async () => {
      if (closing) return;
      closing = true;
      try {
        const typed = contentRef.current;
        const before = savedRef.current;
        if (typed !== null && !sameText(typed, before)) {
          if (stuckRef.current) return;
          const when = new Date();
          const stamped = stampFor(typed, when);
          const text = withLineEndingsOf(stamped, before);
          const result = await api.writeFileGuarded(path, text, await hashContent(before));
          if (result?.status !== "written") {
            setStuck({
              path,
              text:
                result?.status === "conflict"
                  ? "This note was changed somewhere else. What you typed here is not saved."
                  : "This note could not be saved. It may have been moved or deleted.",
            });
            return;
          }
        }
        await api.windowCloseNow?.();
      } finally {
        closing = false;
      }
    });
  }, [path, stampFor]);

  /** After a refused save: take the file as it is now, giving up what was typed here. */
  const loadAgain = useCallback(async () => {
    const text = await window.electronAPI?.readFile(path);
    if (text === null || text === undefined) {
      setProblem({ path, text: "This note is no longer there." });
    } else {
      setDoc({ path, content: text, saved: text });
      setProblem(null);
    }
    setStuck(null);
  }, [path]);

  /** After a refused save: write what is here over whatever is on disk. */
  const saveAnyway = useCallback(async () => {
    const typed = contentRef.current;
    if (typed === null) return;
    const when = new Date();
    const stamped = sameText(typed, savedRef.current) ? typed : stampFor(typed, when);
    const text = withLineEndingsOf(stamped, savedRef.current);
    if (await window.electronAPI?.writeFile(path, text)) {
      if (stamped !== typed) showStamp(when);
      setDoc((d) => (d && d.path === path ? { ...d, saved: text } : d));
      setProblem(null);
      setStuck(null);
    }
  }, [path, stampFor, showStamp]);

  // A web link opens in the browser: left to itself, a click would take this
  // window there. The press is kept from the editor, as below.
  const webLink = (event: React.MouseEvent) => {
    const href = (event.target as HTMLElement).closest("a.md-link")?.getAttribute("href");
    return href && /^(https?:|mailto:)/i.test(href) ? href : null;
  };
  const openWebLink = useCallback((event: React.MouseEvent) => {
    const href = webLink(event);
    if (!href) return;
    event.preventDefault();
    event.stopPropagation();
    void window.electronAPI?.openExternal(href);
  }, []);

  /** Shows the note a wiki link leads to here. */
  const showNote = useCallback(
    async (target: string) => {
      const wanted = target.split("#")[0].replace(NOTE, "").replace(/\\/g, "/").toLowerCase();
      if (!wanted || !vaultPath || !window.electronAPI) return;
      const files = await window.electronAPI.listAllFiles(vaultPath);
      const strip = (text: string) => text.replace(NOTE, "").replace(/\\/g, "/").toLowerCase();
      const found = files.find((f) => strip(f.fileName) === wanted || strip(f.relativePath) === wanted);
      if (found && found.filePath !== path) {
        // What is typed here is saved before the window moves on.
        if (contentRef.current !== null && !sameText(contentRef.current, savedRef.current)) {
          const result = await window.electronAPI.writeFileGuarded(
            path,
            withLineEndingsOf(stampFor(contentRef.current, new Date()), savedRef.current),
            await hashContent(savedRef.current)
          );
          // Stay on this note when it could not be saved: leaving would lose the text.
          if (result.status !== "written") return;
        }
        setPath(found.filePath);
      }
    },
    [vaultPath, path, stampFor]
  );

  /** Goes to the heading or block of this note that a link names: "#Heading", "#^block". */
  const showPlace = useCallback((fragment: string) => {
    const view = viewRef.current;
    const { anchor } = splitWikiTarget(fragment);
    const line = view && anchor ? findAnchorLine(view.state.doc.toString(), anchor) : null;
    if (!view || line === null) return;
    const pos = view.state.doc.line(line).from;
    // EditorView is imported as a type only here; reach the static through the instance.
    const View = view.constructor as typeof EditorView;
    view.dispatch({
      selection: { anchor: pos },
      effects: View.scrollIntoView(pos, { y: "start", yMargin: 24 }),
    });
    view.focus();
  }, []);

  // A click on a link to another note shows that note here, and one on a
  // link to a heading of this note goes there.
  const followLink = useCallback(
    (event: React.MouseEvent) => {
      const link = (event.target as HTMLElement).closest<HTMLElement>(".md-wikilink[data-target], a.md-link[data-vault-link]");
      const target = link?.getAttribute("data-target");
      const place = placeInNote(target, link?.getAttribute("data-vault-link"));
      // In an embedded note such a link names a heading of that note, which is not the one shown here.
      if (event.button === 0 && link && place && !noteContaining(link)) {
        event.preventDefault();
        event.stopPropagation();
        showPlace(place);
        return;
      }
      const toNote = Boolean(target && vaultPath && target.split("#")[0]);
      if (!toNote && !(event.button === 0 && webLink(event))) return;
      // On the press, and kept from the editor: it would move the cursor
      // onto the link's line, which shows the line as written and takes the
      // link away before a click could reach it.
      event.preventDefault();
      event.stopPropagation();
      if (toNote) void showNote(target!);
    },
    [vaultPath, showNote, showPlace]
  );

  // What Vim's commands about the app do in this window (issue 146). It saves
  // by itself, and closing it waits for what is not saved yet.
  useEffect(() => {
    const close = () => { void window.electronAPI?.windowClose(); };
    setVimCommands({
      close,
      saveAndClose: close,
      followLink: (link) => {
        const place = link.kind === "wiki" ? placeInNote(link.target, null) : placeInNote(null, link.destination);
        if (place) showPlace(place);
        else if (link.kind === "wiki") void showNote(link.target);
        else if (/^<?(https?:|mailto:)/i.test(link.destination)) {
          const { path: address, fragment } = parseDestination(link.destination);
          void window.electronAPI?.openExternal(address + fragment);
        }
      },
    });
    return () => setVimCommands({});
  }, [showNote, showPlace]);

  const name = path.split(/[\\/]/).pop()?.replace(NOTE, "") || "Note";
  return (
    <div className="popout" data-vault-path={vaultPath ?? ""} data-open-file={path} onMouseDownCapture={followLink} onClickCapture={openWebLink}>
      <div className="popout-bar">
        <span className="popout-name" title={path}>
          {name}
        </span>
        {stuck?.path === path ? (
          <span className="popout-stuck">
            <span className="popout-state popout-warning">{stuck.text}</span>
            <button className="popout-btn" onClick={() => void loadAgain()} title="Show the note as it is on disk now">
              Load the other version
            </button>
            <button className="popout-btn" onClick={() => void saveAnyway()} title="Write what is in this window over it">
              Save mine anyway
            </button>
          </span>
        ) : (
          <span className="popout-state">
            <VimMode />{" "}
            {problem?.path === path ? problem.text : content === null ? "" : sameText(content, saved) ? "Saved" : "Saving…"}
          </span>
        )}
      </div>
      <div className="popout-editor" style={noteFont}>
        {content !== null && (
          <Editor
            // The editor takes the choice up when it is made.
            key={`${hideProperties} ${path}`}
            hideProperties={hideProperties}
            content={content}
            onChange={setContent}
            vaultPath={vaultPath ?? undefined}
            onViewReady={(view) => {
              viewRef.current = view;
            }}
          />
        )}
      </div>
    </div>
  );
}
