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
  gitSyncSeconds: 5,
  gitSyncDeletions: false,
  syncOnSave: false,
  pullOnOpen: false,
  commitMessageFormat: 'Sync {date} {time}',
  theme: 'catppuccin-mocha',
  followSystemTheme: false,
  lightTheme: 'catppuccin-latte',
  darkTheme: 'catppuccin-mocha',
  autoUpdate: true,
};

/**
 * How often the open vault can sync with its Git remote: the seconds from the
 * end of one sync to the start of the next. 0 is off: the vault is pulled
 * when it opens, and synced when Sync Now is tapped.
 */
export const GIT_SYNC_OPTIONS = [
  { seconds: 5, label: 'Every 5s' },
  { seconds: 30, label: 'Every 30s' },
  { seconds: 60, label: 'Every minute' },
  { seconds: 5 * 60, label: 'Every 5 minutes' },
  { seconds: 15 * 60, label: 'Every 15 minutes' },
  { seconds: 60 * 60, label: 'Every hour' },
  { seconds: 0, label: 'Off' },
] as const;

/** A saved choice that is not one of the options is the default. */
export function normalizeGitSyncSeconds(value: unknown): number {
  return GIT_SYNC_OPTIONS.find(({ seconds }) => seconds === value)?.seconds ?? DEFAULT_SETTINGS.gitSyncSeconds;
}

export async function loadSettings(): Promise<AppSettings> {
  const saved = await getItem<Partial<AppSettings>>(KEYS.SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    fileSortMode: normalizeFileSortMode(saved?.fileSortMode),
    gitSyncSeconds: normalizeGitSyncSeconds(saved?.gitSyncSeconds),
    gitSyncDeletions: saved?.gitSyncDeletions === true,
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await setItem(KEYS.SETTINGS, settings);
}
