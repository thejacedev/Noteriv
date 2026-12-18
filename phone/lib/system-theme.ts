/**
 * "Follow the system": one theme while the phone is set to light, another
 * while it is set to dark, as on the desktop (`desktop/src/lib/system-theme.ts`).
 *
 * The phone's setting comes from React Native's `useColorScheme()`, which
 * answers "light", "dark", or nothing when the system has not said.
 */

import type { AppSettings } from '@/types';

export type ColorScheme = 'light' | 'dark';

type ThemeChoice = Pick<AppSettings, 'theme' | 'followSystemTheme' | 'lightTheme' | 'darkTheme'>;

/** "light" or "dark" when the system said which, or null when it did not. */
export function knownScheme(scheme: unknown): ColorScheme | null {
  return scheme === 'light' || scheme === 'dark' ? scheme : null;
}

/**
 * The id of the theme to show. The chosen `theme` is never changed by
 * following the system, and it is shown while the system has not said.
 */
export function themeToShow(settings: ThemeChoice, scheme: unknown): string {
  const known = knownScheme(scheme);
  if (!settings.followSystemTheme || !known) return settings.theme;
  return (known === 'dark' ? settings.darkTheme : settings.lightTheme) || settings.theme;
}

/**
 * Which setting a theme picked in Settings belongs in. While the system is
 * followed, that is the side being edited: the one showing now unless the
 * other side was chosen.
 */
export function themeSettingFor(
  settings: ThemeChoice,
  side: ColorScheme
): 'theme' | 'lightTheme' | 'darkTheme' {
  if (!settings.followSystemTheme) return 'theme';
  return side === 'dark' ? 'darkTheme' : 'lightTheme';
}
