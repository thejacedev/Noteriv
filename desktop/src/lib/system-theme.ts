/**
 * "Follow the system": one theme while the system is set to light, another
 * while it is set to dark.
 *
 * Whether the system is light or dark comes from two places. The web view
 * answers `prefers-color-scheme`, and on Windows and macOS that is the
 * system's setting. On Linux the web view answers from GTK 3, which does not
 * read the setting desktops use now, so the app also asks the desktop itself
 * (`src-tauri/src/system_theme.rs`) and that answer wins when there is one.
 */

import type { AppSettings } from "./settings";

export type ColorScheme = "light" | "dark";

type ThemeChoice = Pick<AppSettings, "theme" | "followSystemTheme" | "lightTheme" | "darkTheme">;

/** The id of the theme to show. The chosen `theme` is never changed by following the system. */
export function themeToShow(settings: ThemeChoice, scheme: ColorScheme): string {
  if (!settings.followSystemTheme) return settings.theme;
  return (scheme === "dark" ? settings.darkTheme : settings.lightTheme) || settings.theme;
}

/** Which setting a theme picked in Settings belongs in: the one that is showing now. */
export function themeSettingFor(settings: ThemeChoice, scheme: ColorScheme): "theme" | "lightTheme" | "darkTheme" {
  if (!settings.followSystemTheme) return "theme";
  return scheme === "dark" ? "darkTheme" : "lightTheme";
}

/** The desktop's own answer when it gave one, or else the web view's. */
export function resolveScheme(desktop: unknown, webViewDark: boolean): ColorScheme {
  if (desktop === "dark" || desktop === "light") return desktop;
  return webViewDark ? "dark" : "light";
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

let desktop: ColorScheme | null = null;
let asked: Promise<void> | null = null;
let last: ColorScheme | null = null;
const listeners = new Set<(scheme: ColorScheme) => void>();

function webViewDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

/** Whether the system is set to light or dark, as far as is known now. */
export function systemScheme(): ColorScheme {
  return resolveScheme(desktop, webViewDark());
}

function changed() {
  const now = systemScheme();
  if (now === last) return;
  last = now;
  for (const listener of listeners) listener(now);
}

function takeDesktop(value: unknown) {
  desktop = value === "dark" || value === "light" ? value : null;
  changed();
}

/**
 * Starts listening to both sources, once, and asks the desktop for its
 * answer. Resolves when that answer is in, so that the first theme shown is
 * the right one. Safe to call from every window and more than once.
 */
export function followSystemScheme(): Promise<void> {
  if (asked) return asked;
  if (typeof window === "undefined") return Promise.resolve();
  last = systemScheme();
  if (typeof window.matchMedia === "function") {
    window.matchMedia(DARK_QUERY).addEventListener("change", changed);
  }
  const api = window.electronAPI;
  api?.onSystemColorScheme?.(takeDesktop);
  asked = (api?.getSystemColorScheme?.() ?? Promise.resolve(null)).then(takeDesktop, () => undefined);
  return asked;
}

/** Calls `listener` whenever the system goes from light to dark or back. Returns how to stop. */
export function onSystemSchemeChange(listener: (scheme: ColorScheme) => void): () => void {
  void followSystemScheme();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
