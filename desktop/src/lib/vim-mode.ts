/**
 * Vim's keys in Live and Source (issue 146), from the @replit/codemirror-vim
 * package, for an editor that follows the "Vim mode" setting.
 *
 * The package is loaded when there is first an editor with the setting on.
 */

import { redoDepth, undoDepth } from "@codemirror/commands";
import { Compartment, Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { CodeMirror } from "@replit/codemirror-vim";
import { hiddenUpTo } from "./hidden-properties";
import { isAppHotkey } from "./hotkeys";
import { linkPattern } from "./link-text";
import { InsertVisits } from "./vim-undo";
import { onVimSettingChange, showVimMode, vimCommands, vimModeEditor, vimWanted, type LinkAtCursor } from "./vim-store";

type VimPackage = typeof import("@replit/codemirror-vim");

let vim: VimPackage | null = null;
let loading: Promise<void> | null = null;

/** Loads the package, once. Tried again the next time it is asked for when that failed. */
export function loadVim(): Promise<void> {
  loading ??= import("@replit/codemirror-vim").then(
    (loaded) => {
      connect(loaded);
      vim = loaded;
    },
    (error) => {
      loading = null;
      console.error("Vim mode could not be loaded", error);
    }
  );
  return loading;
}

/** A mode's name for the status bar. */
export function vimModeName(mode: string, subMode?: string): string {
  if (mode === "visual" && subMode === "linewise") return "V-LINE";
  if (mode === "visual" && subMode === "blockwise") return "V-BLOCK";
  return mode.toUpperCase();
}

/** The link that the character at `column` of a line belongs to. */
export function linkInLine(line: string, column: number): LinkAtCursor | null {
  const around = (match: RegExpMatchArray) => match.index! <= column && column < match.index! + match[0].length;
  for (const match of line.matchAll(/\[\[([^\[\]|]+)(?:\|[^\[\]]*)?\]\]/g)) {
    if (around(match)) return { kind: "wiki", target: match[1].trim() };
  }
  for (const match of line.matchAll(linkPattern())) {
    if (around(match)) return { kind: "markdown", destination: match[2] };
  }
  return null;
}

/**
 * A key as the character it types. On Windows AltGr is Ctrl and Alt at once,
 * and many keyboards need it for `{`, `[`, `@` and `~`, which are commands.
 */
export function typedWithAltGr(event: KeyboardEvent): KeyboardEvent {
  if (!event.ctrlKey || !event.altKey || event.key.length !== 1 || !event.getModifierState?.("AltGraph")) return event;
  const { key, code, shiftKey, metaKey } = event;
  return { key, code, shiftKey, metaKey, ctrlKey: false, altKey: false } as KeyboardEvent;
}

/** What each editor's visits to Insert mode were, for `u` and `Ctrl+R`. */
const insertVisits = new WeakMap<EditorView, InsertVisits>();

/** Sets the package up once: the app's own commands, undo by visits to Insert mode, and the system's clipboard. */
function connect({ Vim, CodeMirror }: VimPackage) {
  const { undo, redo } = CodeMirror.commands;
  CodeMirror.commands.undo = (cm: CodeMirror) => {
    const { state } = cm.cm6;
    for (let steps = insertVisits.get(cm.cm6)?.undoSteps(undoDepth(state)) ?? 1; steps > 0; steps--) undo(cm);
  };
  CodeMirror.commands.redo = (cm: CodeMirror) => {
    const { state } = cm.cm6;
    const steps = insertVisits.get(cm.cm6)?.redoSteps(undoDepth(state)) ?? 1;
    for (let left = Math.min(steps, redoDepth(state)); left > 0; left--) redo(cm);
  };


  const nameOf = Vim.vimKeyFromEvent;
  Vim.vimKeyFromEvent = (event, state) => nameOf(typedWithAltGr(event), state);

  // A command is run after its prompt is gone and the editor has the focus back.
  const later = (run: () => void) => {
    setTimeout(run, 0);
  };
  Vim.defineEx("write", "w", () => later(() => vimCommands().save?.()));
  Vim.defineEx("quit", "q", () => later(() => vimCommands().close?.()));
  Vim.defineEx("wq", "wq", () => later(() => vimCommands().saveAndClose?.()));
  Vim.defineEx("xit", "x", () => later(() => vimCommands().saveAndClose?.()));
  Vim.defineEx("edit", "e", (_cm, params) => {
    const query = (params.argString ?? "").trim();
    later(() => vimCommands().open?.(query));
  });

  Vim.defineAction("followLink", (cm) => {
    const { line, ch } = cm.getCursor();
    const link = linkInLine(cm.getLine(line), ch);
    if (link) later(() => vimCommands().followLink?.(link));
  });
  Vim.mapCommand("gd", "action", "followLink", {}, { context: "normal" });

  // `"+p` pastes what the system's clipboard holds. Where nothing can be read
  // from it, what `"+y` copied last is pasted.
  Vim.defineAction("paste", function (this: unknown, cm, args, vimState) {
    const paste = (this as { continuePaste: (...rest: unknown[]) => void }).continuePaste.bind(this);
    const register = Vim.getRegisterController().getRegister(args.registerName);
    if (args.registerName !== "+") {
      paste(cm, args, vimState, register.toString(), register);
      return;
    }
    void readClipboard().then((read) => {
      const text = read ?? register.toString();
      if (!text || !cm.cm6.dom.isConnected) return;
      // Text from elsewhere is whole lines when it ends with one.
      const own = text === register.toString();
      // The command it belongs to is over: without an operation of its own it would be undone together with what came before.
      cm.operation(() => paste(cm, args, vimState, text, own ? register : { linewise: text.endsWith("\n"), blockwise: false }));
    });
  });
}

/**
 * The text on the system's clipboard: "" when it holds a picture, null when
 * there is none to be had. On Linux the page is only given what was copied in
 * the app itself, so there the app reads it, once the window has seen the
 * keys `"+p` (see `src-tauri/src/clipboard.rs`).
 */
async function readClipboard(): Promise<string | null> {
  const fromApp = await window.electronAPI?.takeClipboardPaste?.().catch(() => null);
  if (fromApp) return "text" in fromApp ? fromApp.text : "";
  try {
    return (await navigator.clipboard.readText()) || null;
  } catch {
    return null;
  }
}

/** Ctrl with one of these is Vim's while its keys are commands, and the app's (or the editor's) while text is typed. */
const CTRL_KEYS = new Set(["a", "b", "c", "d", "f", "i", "o", "q", "r", "u", "v", "x", "y", "["]);

/** Whether a key press goes to Vim although the app has a shortcut for it. */
function vimTakes(view: EditorView, event: KeyboardEvent): boolean {
  if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || !CTRL_KEYS.has(event.key.toLowerCase())) return false;
  const state = vim?.getCM(view)?.state.vim;
  return Boolean(state && !state.insertMode);
}

/**
 * App shortcuts win over the editor's own bindings for the same keys: the key
 * press still reaches the app's handler on the window. In Vim's Normal and
 * Visual modes its own Ctrl keys win over both.
 */
export function appShortcuts(): Extension {
  return Prec.highest(EditorView.domEventHandlers({ keydown: (event, view) => isAppHotkey(event) && !vimTakes(view, event) }));
}

const colors = Prec.highest(
  EditorView.theme({
    ".cm-fat-cursor": { background: "var(--accent) !important", color: "var(--bg-primary) !important" },
    "&:not(.cm-focused) .cm-fat-cursor": {
      background: "none !important",
      outline: "solid 1px var(--accent) !important",
      color: "transparent !important",
    },
    ".cm-vim-panel": {
      padding: "4px 12px",
      background: "var(--bg-secondary)",
      color: "var(--text-primary)",
      fontFamily: "var(--editor-font, monospace)",
      fontSize: "13px",
    },
    ".cm-vim-panel input": { color: "inherit", font: "inherit" },
  })
);

function extension(): Extension {
  return vimWanted() && vim ? [vim.vim(), colors] : [];
}

/** The number of lines at the top of a note that this editor does not show: its properties. */
function hiddenLines(state: EditorState): number {
  const body = hiddenUpTo(state);
  return body === 0 ? 0 : state.doc.lineAt(body).number - 1;
}

/**
 * The first line of a note whose properties are hidden is the first one that
 * is shown: `gg`, `:%s` and a search that starts over begin there.
 */
function startBelowHidden(view: EditorView, cm: CodeMirror) {
  cm.firstLine = () => hiddenLines(view.state);
  const search = cm.getSearchCursor.bind(cm);
  cm.getSearchCursor = (query, start) => {
    const first = hiddenLines(view.state);
    const cursor = search(query, start.line < first ? cm.posFromIndex(hiddenUpTo(view.state)) : start);
    if (first === 0) return cursor;
    const find = cursor.find;
    cursor.find = (back) => {
      const match = find.call(cursor, back);
      return match && (cursor.from()?.line ?? first) < first ? null : match;
    };
    return cursor;
  };
}

/** Goes into an editor's setup, before its other keys. The editor then follows the setting. */
export function vimSetting(): Extension {
  const compartment = new Compartment();
  const follow = ViewPlugin.fromClass(
    class {
      private readonly stop: () => void;
      private destroyed = false;
      private cm: CodeMirror | null = null;

      constructor(private readonly view: EditorView) {
        this.stop = onVimSettingChange(() => this.apply());
        if (vim) this.connect();
        else this.apply();
      }

      private apply() {
        if (this.destroyed) return;
        if (vimWanted() && !vim) {
          void loadVim().then(() => {
            if (vim) this.apply();
          });
          return;
        }
        if (Boolean(this.cm) === vimWanted()) return;
        this.view.dispatch({ effects: compartment.reconfigure(extension()) });
        this.connect();
      }

      /** Follows the mode of the editor's Vim, when it has one. */
      private connect() {
        const cm = vimWanted() ? vim?.getCM(this.view) ?? null : null;
        if (cm === this.cm) return;
        this.cm = cm;
        if (!cm) {
          insertVisits.delete(this.view);
          showVimMode(this.view, null);
          return;
        }
        startBelowHidden(this.view, cm);
        const visits = new InsertVisits();
        insertVisits.set(this.view, visits);
        cm.on("vim-mode-change", ({ mode, subMode }: { mode: string; subMode?: string }) => {
          const depth = undoDepth(this.view.state);
          if (mode === "insert" || mode === "replace") visits.entered(depth);
          else visits.left(depth);
          showVimMode(this.view, vimModeName(mode, subMode));
        });
        if (!vimModeEditor() || this.view.hasFocus) this.showOwn();
      }

      private showOwn() {
        const state = this.cm?.state.vim;
        if (!state) return;
        const mode = state.visualMode ? "visual" : state.insertMode ? "insert" : "normal";
        const subMode = state.visualLine ? "linewise" : state.visualBlock ? "blockwise" : undefined;
        showVimMode(this.view, vimModeName(mode, subMode));
      }

      update(update: ViewUpdate) {
        if (update.focusChanged && this.view.hasFocus && vimModeEditor() !== this.view) this.showOwn();
        const visits = insertVisits.get(this.view);
        if (!visits) return;
        if (update.docChanged) {
          if (update.transactions.some((tr) => tr.isUserEvent("undo") || tr.isUserEvent("redo"))) return;
          visits.changed(undoDepth(update.startState), undoDepth(update.state));
          // A command runs to its end before anything that waits.
          queueMicrotask(() => visits.commandOver());
        } else if (update.transactions.some((tr) => tr.isUserEvent("select"))) {
          visits.moved(undoDepth(update.state));
        }
      }

      destroy() {
        this.destroyed = true;
        this.stop();
        showVimMode(this.view, null);
      }
    }
  );
  return [Prec.high(compartment.of(extension())), follow];
}
