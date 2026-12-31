export interface Vault {
  id: string;
  name: string;
  path: string;
  gitRemote: string | null;
  // Needed for arbitrary self-hosted hosts where the URL alone cannot identify the forge.
  gitProvider?: GitProvider;
  gitBranch: string;
  autoSync: boolean;
  lastOpened: number;
  /** The WebDAV folder this vault syncs with, if any. Its password is kept apart, in the app's storage. */
  webdav?: VaultWebDav | null;
  /** Public connection details only. The device token and key live in SecureStore. */
  selfHost?: { url: string; vault: string } | null;
}

export interface VaultWebDav {
  /** The server's WebDAV address. */
  url: string;
  username: string;
  /** The folder on the server, for example `/Noteriv`. */
  remotePath: string;
  /**
   * The name of the certificate in this phone's own store that is shown to the
   * server when it asks for one. Android only; most servers never ask.
   */
  clientCertificate?: string | null;
}

export type GitProvider = 'github' | 'gitlab' | 'gitea';

export type FileSortMode = 'name' | 'name-desc' | 'modified-desc' | 'modified-asc' | 'created-desc' | 'created-asc';

export interface AppSettings {
  fileSortMode: FileSortMode;
  autoSaveInterval: number;
  spellCheck: boolean;
  accentColor: string;
  fontSize: number;
  lineHeight: number;
  editorFont: string;
  tabSize: number;
  /** Not used on the phone, which goes by `gitSyncSeconds`. Minutes, as on the desktop, where 0 is off. */
  gitSyncInterval: number;
  /** Seconds from the end of one Git sync of the open vault to the start of the next; 0 is off. See GIT_SYNC_OPTIONS. */
  gitSyncSeconds: number;
  /**
   * Whether a note deleted or renamed in the app is deleted under that name on
   * the Git remote too. Off, it comes back from the remote on the next sync.
   */
  gitSyncDeletions: boolean;
  syncOnSave: boolean;
  pullOnOpen: boolean;
  commitMessageFormat: string;
  theme: string;
  /**
   * Show `lightTheme` while the phone is set to light and `darkTheme` while it
   * is set to dark, instead of `theme`. `theme` is kept as it is.
   */
  followSystemTheme: boolean;
  lightTheme: string;
  darkTheme: string;
  autoUpdate: boolean;
}

export interface WorkspaceState {
  openTabs: string[];
  activeTab: string | null;
  expandedFolders: string[];
  viewMode: 'edit' | 'preview';
  fileOrder?: Record<string, string[]>;
  bookmarks?: string[];
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  /** Local filesystem modification time in milliseconds, when available. */
  modifiedAt?: number;
  /**
   * When the file was made, in milliseconds: the date the app keeps for it
   * (lib/created-dates.ts), or the file system's creation time until it has
   * one. On Android that is the modification time.
   */
  createdAt?: number;
}

export interface SearchResult {
  filePath: string;
  fileName: string;
  line: number;
  text: string;
}

export interface HotkeyBinding {
  action: string;
  keys: string;
}
