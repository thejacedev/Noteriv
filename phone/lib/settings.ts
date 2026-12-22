import { AppSettings } from '@/types';
import { getItem, setItem, KEYS } from './storage';
import { normalizeFileSortMode } from './file-sort';

export const DEFAULT_SETTINGS: AppSettings = {
  fileSortMode: 'name',
  autoSaveInterval: 30,
  spellCheck: true,
  accentColor: '#89b4fa',
  fontSize: 16,
  lineHeight: 1.6,
  editorFont: 'monospace',
  tabSize: 4,
  gitSyncInterval: 0,
  syncOnSave: false,
  pullOnOpen: false,
  commitMessageFormat: 'Sync {date} {time}',
  theme: 'catppuccin-mocha',
  followSystemTheme: false,
  lightTheme: 'catppuccin-latte',
  darkTheme: 'catppuccin-mocha',
  autoUpdate: true,
};

export async function loadSettings(): Promise<AppSettings> {
  const saved = await getItem<Partial<AppSettings>>(KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...saved, fileSortMode: normalizeFileSortMode(saved?.fileSortMode) };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await setItem(KEYS.SETTINGS, settings);
}
