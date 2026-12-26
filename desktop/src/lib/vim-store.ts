/**
 * The "Vim mode" setting, what its commands do in this window, and the mode
 * that is shown, where every editor and the status bar can read them.
 *
 * Settings are applied to the whole window at once (`applySettings`), and an
 * editor may be created before they are loaded or changed while it is open,
 * so each editor follows this value (see `vim-mode.ts`).
 */

/** A link in a line of text: a wiki link's target, or a markdown link's address as it is written. */
export type LinkAtCursor = { kind: "wiki"; target: string } | { kind: "markdown"; destination: string };

/** What the commands that are about the app, and not the text, do in this window. */
export interface VimCommands {
  /** `:w` */
  save?: () => void;
  /** `:q` */
  close?: () => void;
  /** `:wq` and `:x` */
  saveAndClose?: () => void;
  /** `:e`, with what was typed behind it. */
  open?: (query: string) => void;
  /** `gd` on a link. */
  followLink?: (link: LinkAtCursor) => void;
}

let wanted = false;
const settingListeners = new Set<() => void>();

export function vimWanted(): boolean {
  return wanted;
}

/** Turns Vim's keys on or off in every editor of the window. */
export function setVimMode(value: unknown) {
  const next = value === true;
  if (next === wanted) return;
  wanted = next;
  for (const listener of [...settingListeners]) listener();
}

/** Calls `listener` whenever the setting changes. Returns the call that stops it. */
export function onVimSettingChange(listener: () => void): () => void {
  settingListeners.add(listener);
  return () => {
    settingListeners.delete(listener);
  };
}

let commands: VimCommands = {};

/** Says what `:w`, `:q` and the like do. A later call replaces an earlier one. */
export function setVimCommands(next: VimCommands) {
  commands = next;
}

export function vimCommands(): VimCommands {
  return commands;
}

/** The editor whose mode is shown, and that mode. */
let shown: { editor: object; mode: string } | null = null;
const modeListeners = new Set<() => void>();

/** The mode of the editor that was last used, as Vim names it ("NORMAL"), or null without Vim. */
export function currentVimMode(): string | null {
  return shown?.mode ?? null;
}

/** The editor the shown mode belongs to. */
export function vimModeEditor(): object | null {
  return shown?.editor ?? null;
}

/** Shows an editor's mode, or with null takes it away if it is the one that is shown. */
export function showVimMode(editor: object, mode: string | null) {
  if (mode === null ? shown?.editor !== editor : shown?.editor === editor && shown.mode === mode) return;
  shown = mode === null ? null : { editor, mode };
  for (const listener of [...modeListeners]) listener();
}

export function onVimModeChange(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}
