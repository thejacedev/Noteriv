// Follow the system: which theme shows, and which setting a picked theme goes into.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { knownScheme, themeSettingFor, themeToShow } from '@/lib/system-theme';
import { DEFAULT_SETTINGS } from '@/lib/settings';
import { BUILT_IN_THEMES } from '@/constants/theme';

const chosen = { theme: 'nord', followSystemTheme: false, lightTheme: 'catppuccin-latte', darkTheme: 'dracula' };
const following = { ...chosen, followSystemTheme: true };

describe('themeToShow', () => {
  it('shows the chosen theme while the system is not followed, whatever the phone says', () => {
    assert.equal(themeToShow(chosen, 'light'), 'nord');
    assert.equal(themeToShow(chosen, 'dark'), 'nord');
    assert.equal(themeToShow(chosen, null), 'nord');
  });

  it('shows the light or the dark theme while the system is followed', () => {
    assert.equal(themeToShow(following, 'light'), 'catppuccin-latte');
    assert.equal(themeToShow(following, 'dark'), 'dracula');
  });

  it('shows the chosen theme while the phone has not said light or dark', () => {
    assert.equal(themeToShow(following, null), 'nord');
    assert.equal(themeToShow(following, undefined), 'nord');
    assert.equal(themeToShow(following, 'unspecified'), 'nord');
  });

  it('falls back to the chosen theme when a side is empty', () => {
    assert.equal(themeToShow({ ...following, darkTheme: '' }, 'dark'), 'nord');
  });
});

describe('themeSettingFor', () => {
  it('is the chosen theme while the system is not followed', () => {
    assert.equal(themeSettingFor(chosen, 'light'), 'theme');
    assert.equal(themeSettingFor(chosen, 'dark'), 'theme');
  });

  it('is the side being edited while the system is followed', () => {
    assert.equal(themeSettingFor(following, 'light'), 'lightTheme');
    assert.equal(themeSettingFor(following, 'dark'), 'darkTheme');
  });
});

describe('defaults', () => {
  it('does not follow the system until it is turned on, so an update changes no one\'s theme', () => {
    assert.equal(DEFAULT_SETTINGS.followSystemTheme, false);
  });

  it('names a light and a dark theme that exist', () => {
    const light = BUILT_IN_THEMES.find((t) => t.id === DEFAULT_SETTINGS.lightTheme);
    const dark = BUILT_IN_THEMES.find((t) => t.id === DEFAULT_SETTINGS.darkTheme);
    assert.equal(light?.type, 'light');
    assert.equal(dark?.type, 'dark');
  });

  it('only knows light and dark', () => {
    assert.equal(knownScheme('light'), 'light');
    assert.equal(knownScheme('dark'), 'dark');
    assert.equal(knownScheme('unspecified'), null);
  });
});
