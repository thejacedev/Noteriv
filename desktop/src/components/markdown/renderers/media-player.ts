/**
 * Players for sound and video in a note: `![[clip.mp4]]`, `![](clip.mp4)`,
 * and the same inside an embedded note.
 *
 * A file of the vault is not read until its player is started: a recording
 * or a film can be large, and a note may hold several. What is drawn first is
 * a start button with the file's name. A press on it reads the file and puts
 * the system's player in its place, playing.
 *
 * The markup of a player never changes, whatever state it is in: the editor
 * keeps the element of a widget whose markup stayed the same, and a player
 * that was drawn anew on every move of the cursor could not play.
 */

import {
  MAX_PLAYABLE_BYTES,
  playsAnything,
  readFileBlob,
  sizeInWords,
  type MediaRead,
  type PlayerKind,
} from "@/lib/media-files";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The start of a player for a sound or video file inside the vault. */
export function localMediaTag(absPath: string, kind: PlayerKind, label: string): string {
  return (
    `<span class="md-media md-media-${kind}" data-local-media="${escapeHtml(absPath)}" ` +
    `data-media-kind="${kind}" data-media-label="${escapeHtml(label)}">` +
    `<span class="md-media-start" role="button" title="${kind === "audio" ? "Play" : "Play video"}">` +
    `<span class="md-media-glyph"></span><span class="md-media-name">${escapeHtml(label)}</span>` +
    `</span></span>`
  );
}

let plays: boolean | null = null;

/** False where the app cannot play sound or video at all (`playsAnything` says why that happens). Asked once. */
export function systemPlays(): boolean {
  if (plays !== null) return plays;
  if (typeof document === "undefined") return true;
  const players = { video: document.createElement("video"), audio: document.createElement("audio") };
  plays = playsAnything((kind, type) => players[kind].canPlayType(type));
  return plays;
}

/** What is said in place of a player where nothing can be played. */
export function noSupport(name: string): string {
  return `${name || "This file"} cannot be played: this copy of the app has no support for sound and video.`;
}

/** A player for sound or video at a web address. The system's player fetches it itself. */
export function remoteMediaTag(url: string, kind: PlayerKind, label: string): string {
  return playerOrNote(
    `<${kind} controls preload="metadata" class="md-embed-media md-embed-${kind}-player" ` +
      `src="${escapeHtml(url)}" title="${escapeHtml(label)}"></${kind}>`,
    label
  );
}

/**
 * A player that is written out ready-made (one of a web address): kept where
 * the app can play, and named where it cannot. An app that cannot play must
 * never be handed a player, which makes it hang.
 */
export function playerOrNote(player: string, label: string): string {
  return systemPlays() ? player : `<span class="md-media-note">${escapeHtml(noSupport(label))}</span>`;
}

/**
 * Object URLs of the files that were played, by path, oldest first. They are
 * kept so that a player the editor draws again (after a scroll, or an edit
 * on its line) has its file at once, and so has a tab that is come back to.
 * Once they add up to more than `KEPT_BYTES`, the ones no player shows are
 * let go, the least recently used first.
 */
const kept = new Map<string, { url: string; size: number }>();
const KEPT_BYTES = 256 * 1024 * 1024;
/** Files being read, so that two players of one file read it once. */
const reading = new Map<string, Promise<MediaRead | null>>();
type Progress = (here: number, size: number) => void;
const watching = new Map<string, Set<Progress>>();
/** Files a tab is showing: how many tabs, by path. Their URLs are not let go. */
const held = new Map<string, number>();

function wrappersOf(absPath: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-local-media]")).filter(
    (wrapper) => wrapper.getAttribute("data-local-media") === absPath
  );
}

/**
 * Let go of files no player shows, the least recently used first, until
 * what is kept fits. `next` is one that is about to be shown.
 */
function trim(next?: string) {
  let total = 0;
  for (const entry of kept.values()) total += entry.size;
  for (const [path, entry] of Array.from(kept)) {
    if (total <= KEPT_BYTES) break;
    if (path === next || held.has(path) || wrappersOf(path).some((wrapper) => wrapper.querySelector("video,audio"))) continue;
    URL.revokeObjectURL(entry.url);
    kept.delete(path);
    total -= entry.size;
  }
}

function keep(absPath: string, url: string, size: number) {
  kept.delete(absPath);
  kept.set(absPath, { url, size });
  trim(absPath);
}

/** True when the file was played and is still here: asking for it costs nothing. */
export function isLoaded(absPath: string): boolean {
  return kept.has(absPath);
}

/**
 * The size of a file, without reading it. Null when it cannot be told: the
 * file is not there, or the app cannot say without reading it.
 */
export async function mediaSize(absPath: string): Promise<number | null> {
  const ask = window.electronAPI?.readBinaryChunk;
  if (!ask) return null;
  const piece = await ask(absPath, 0, 0).catch(() => null);
  return piece ? piece.size : null;
}

/** What came of asking for a file: its URL, its size when it is too large to play, or null when it could not be read. */
export type LoadedMedia = { url: string; size: number } | { tooLarge: number } | null;

/**
 * The file of a player as an object URL: at once when it was played before,
 * else read now, piece by piece. `onProgress` is told how far the reading is.
 */
export async function loadMedia(absPath: string, onProgress?: Progress): Promise<LoadedMedia> {
  const ready = kept.get(absPath);
  if (ready) {
    keep(absPath, ready.url, ready.size);
    return ready;
  }
  const files = window.electronAPI;
  if (!files) return null;

  if (onProgress) {
    const listeners = watching.get(absPath) ?? new Set<Progress>();
    listeners.add(onProgress);
    watching.set(absPath, listeners);
  }
  let read = reading.get(absPath);
  if (!read) {
    read = readFileBlob(files, absPath, {
      limit: MAX_PLAYABLE_BYTES,
      onProgress: (here, size) => watching.get(absPath)?.forEach((listener) => listener(here, size)),
    })
      .catch(() => null)
      .finally(() => {
        reading.delete(absPath);
        watching.delete(absPath);
      });
    reading.set(absPath, read);
  }
  const result = await read;
  if (!result || "tooLarge" in result) return result;
  // Another player of the same file may have made the URL a moment ago.
  const url = kept.get(absPath)?.url ?? URL.createObjectURL(result.blob);
  keep(absPath, url, result.size);
  return { url, size: result.size };
}

/** A tab shows this file: its URL stays until `releaseMedia` is called as often. */
export function holdMedia(absPath: string) {
  held.set(absPath, (held.get(absPath) ?? 0) + 1);
}

/** The tab is gone, or shows another file. A large file is let go of here and now. */
export function releaseMedia(absPath: string) {
  const count = (held.get(absPath) ?? 0) - 1;
  if (count > 0) held.set(absPath, count);
  else held.delete(absPath);
  trim();
}

/**
 * Make the players in `root` let go of their files, before they are taken
 * off the page. A player holds a copy of the file it plays. Left to itself
 * it keeps that copy until the page tidies up its memory, which it has no
 * reason to do soon: a video of 300 MB, opened and closed three times, left
 * 900 MB behind.
 */
export function unloadPlayers(root: ParentNode | null | undefined) {
  root?.querySelectorAll<HTMLMediaElement>("video,audio").forEach((player) => {
    try {
      player.pause();
      player.removeAttribute("src");
      player.load();
    } catch {
      // A player that is half gone already has nothing left to let go of.
    }
  });
}

function kindOf(wrapper: HTMLElement): PlayerKind {
  return wrapper.getAttribute("data-media-kind") === "audio" ? "audio" : "video";
}

/** Put a line of text where the player would be: the file is too large, unreadable or of an unknown kind. */
function say(wrapper: HTMLElement, text: string) {
  const note = document.createElement("span");
  note.className = "md-media-note";
  note.textContent = text;
  wrapper.replaceChildren(note);
  wrapper.setAttribute("data-media-state", "note");
}

/**
 * How much a player takes in before it is started. The player for sound
 * turns its wheel, with no length shown, until it has all of the file. The
 * one for video would make a second copy of the file for itself.
 */
export function preloadFor(kind: PlayerKind): "auto" | "metadata" {
  return kind === "audio" ? "auto" : "metadata";
}

/** What is said when the system's player gives up on a file. */
export function cannotPlay(name: string, kind: PlayerKind): string {
  return (
    `${name || "This file"} cannot be played: this computer cannot read this kind of ` +
    `${kind === "audio" ? "sound" : "video"}, or the file is damaged.`
  );
}

function mount(wrapper: HTMLElement, url: string, play: boolean) {
  const kind = kindOf(wrapper);
  const label = wrapper.getAttribute("data-media-label") || "";
  const player = document.createElement(kind);
  player.controls = true;
  player.preload = preloadFor(kind);
  player.className = `md-embed-media md-embed-${kind}-player`;
  player.title = label;
  player.addEventListener("error", () => {
    say(wrapper, cannotPlay(label, kind));
  });
  player.src = url;
  wrapper.replaceChildren(player);
  wrapper.setAttribute("data-media-state", "shown");
  if (play) player.play().catch(() => {});
}

/** Read the file of a player that was started, and play it. */
async function start(wrapper: HTMLElement) {
  const absPath = wrapper.getAttribute("data-local-media");
  if (!absPath || wrapper.getAttribute("data-media-state")) return;

  const label = wrapper.getAttribute("data-media-label") || "";
  if (!systemPlays()) {
    say(wrapper, noSupport(label));
    return;
  }
  const tell = (text: string) => {
    for (const other of wrappersOf(absPath)) {
      if (other.getAttribute("data-media-state") !== "loading") continue;
      const name = other.querySelector(".md-media-name");
      if (name) name.textContent = text;
    }
  };
  wrapper.setAttribute("data-media-state", "loading");
  tell(`Loading ${label}…`);

  const result = await loadMedia(absPath, (here, size) => {
    if (size > 0 && here < size) tell(`Loading ${label}… ${Math.floor((here / size) * 100)}%`);
  });

  // The editor may have drawn the player again while the file was read. The
  // press was for this file, wherever its player is now.
  const target = wrapper.isConnected
    ? wrapper
    : wrappersOf(absPath).find((other) => !other.getAttribute("data-media-state"));
  if (!target) return;
  if (!result) {
    say(target, `${label || "This file"} could not be read.`);
  } else if ("tooLarge" in result) {
    say(
      target,
      `${label || "This file"} is too large to play here (${sizeInWords(result.tooLarge)}). ` +
        `A file of up to ${sizeInWords(MAX_PLAYABLE_BYTES)} plays in the app.`
    );
  } else {
    mount(target, result.url, true);
  }
}

/**
 * Players whose file is here already (it was played before, and the editor
 * drew the player again) get it at once, without a press. Called over and
 * over by the loader in `images.ts`, which makes this the place where the
 * files of players that are gone (their note was closed) are let go of.
 */
export function armMediaPlayers() {
  if (kept.size === 0) return;
  trim();
  document.querySelectorAll<HTMLElement>("[data-local-media]:not([data-media-state])").forEach((wrapper) => {
    const ready = kept.get(wrapper.getAttribute("data-local-media") || "");
    if (ready) mount(wrapper, ready.url, false);
  });
}

let listening = false;

/** One listener for every start button on the page, also those in embedded notes and on canvas cards. */
export function listenForMediaStarts() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const wrapper = target.closest(".md-media-start")?.closest<HTMLElement>("[data-local-media]");
    if (!wrapper) return;
    event.preventDefault();
    event.stopPropagation();
    void start(wrapper);
  });
}
