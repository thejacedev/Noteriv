interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  /** Modified and created, in milliseconds. */
  mtime?: number;
  ctime?: number;
}

interface Vault {
  id: string;
  name: string;
  path: string;
  gitRemote: string | null;
  gitBranch: string;
  autoSync: boolean;
  lastOpened: number;
  /** The emoji beside its name (issue 184). Not checked: `noteIcon` says whether it is one. */
  icon?: string | null;
}

interface AppConfig {
  vaults: Vault[];
  activeVaultId: string | null;
  setupComplete: boolean;
}

interface GitStatus {
  isRepo: boolean;
  changes: number;
  branch: string | null;
  remote: string | null;
  ahead: number;
  behind: number;
}

interface GitLogEntry {
  hash: string;
  author: string;
  date: string;
  message: string;
  /** Of a file's log only: Git's name for the file as it was in the commit. */
  blob?: string;
}

interface GitHubUser {
  valid: boolean;
  username?: string;
  name?: string;
  avatar?: string;
  error?: string;
}

interface GitHubRepo {
  name: string;
  fullName: string;
  private: boolean;
  cloneUrl: string;
  sshUrl: string;
  description: string | null;
  updatedAt: string;
}

interface WorkspaceState {
  openTabs: string[];      // file paths in tab order
  activeTab: string | null;
  expandedFolders: string[]; // folder paths that are expanded
  sidebarCollapsed: boolean;
  sidebarWidth?: number;
  viewMode: "live" | "source" | "view" | "split" | "mindmap";
  fileOrder?: Record<string, string[]>; // dir path -> ordered file/folder names
  fileViewModes?: Record<string, "live" | "source" | "view" | "split" | "mindmap">; // per-file default view modes
  pinnedTabs?: string[]; // file paths of pinned tabs
  panels?: string[]; // the side panels that are open, by the names layouts use; absent up to 3.4.0
  bookmarksPane?: "open" | "closed"; // the bookmarks pane, once opened or closed by hand
}

interface SelfHostInfo {
  url: string;
  revision: number | null;
  sessionOnly: boolean;
  needsUnlock: boolean;
}

interface SelfHostRevision {
  revision: number;
  created: number;
}

/** Where a key is kept: "session" is in memory only. */
type StoredKeyState = "saved" | "session" | "none" | "locked";
type AiKeyState = StoredKeyState;

interface AiQuestion {
  id: string;
  provider: string;
  /** Cloudflare's account ID. The others take none. */
  account: string;
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
}

interface AiAnswer {
  text: string;
  stopped: boolean;
  cutOff: boolean;
  /** What went wrong after a part of the answer had come. */
  error: string | null;
}

interface ElectronAPI {
  // Window controls
  windowMinimize: () => Promise<void>;
  windowMaximize: () => Promise<boolean>;
  /** In or out of full screen through the window manager (issue 101); true when now in full screen. */
  windowToggleFullscreen: () => Promise<boolean>;
  windowClose: () => Promise<void>;
  /**
   * From now on, closing this window calls `callback` instead (issue 79); the
   * window closes when the page calls `windowCloseNow`. The returned function
   * stops that, and the window closes as before.
   */
  onWindowCloseRequested?: (callback: () => void) => () => void;
  /** Close this window now, without asking the page again. */
  windowCloseNow?: () => Promise<void>;
  /** What a command line, a second launch or a noteriv:// link asked for since the last call. */
  takeAppRequests: () => Promise<import("@/lib/app-requests").AppRequest[]>;
  /** Called when a request is waiting to be taken. */
  onAppRequest: (callback: () => void) => () => void;
  /** Open a note in a window of its own. Rejects with a sentence when it cannot. */
  openPopout: (path: string) => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  windowSetTitle: (title: string) => Promise<void>;
  getPlatform: () => Promise<string>;
  /**
   * What the desktop's own setting asks for, where the app reads it itself
   * (Linux, from the settings portal): null when it has no preference or
   * cannot be read, and always null on Windows and macOS, where the web
   * view's `prefers-color-scheme` is the system's answer.
   */
  getSystemColorScheme?: () => Promise<"light" | "dark" | null>;
  /** Called with the same answer when it changes. */
  onSystemColorScheme?: (callback: (scheme: "light" | "dark" | null) => void) => () => void;

  // Workspace state
  loadWorkspace: (vaultPath: string) => Promise<WorkspaceState | null>;
  saveWorkspace: (vaultPath: string, state: WorkspaceState) => Promise<boolean>;

  // File dialogs
  openFile: () => Promise<{ filePath: string; content: string } | null>;
  openFolder: () => Promise<string | null>;
  saveFileDialog: (defaultPath?: string) => Promise<string | null>;
  showOpenDialog: (options: {
    properties?: string[];
    filters?: { name: string; extensions: string[] }[];
    title?: string;
    defaultPath?: string;
  }) => Promise<{ canceled: boolean; filePaths: string[] }>;

  // File system
  readFile: (filePath: string) => Promise<string | null>;
  readTextFile: (filePath: string) => Promise<string>;
  readBinaryFile: (filePath: string) => Promise<string | null>;
  /**
   * Up to `length` bytes of a file from `offset` on, as base64, with the size
   * of the whole file. One call hands over 16 MB at most; `base64` is empty at
   * the end. Large files (a video, a recording) are read through this.
   */
  readBinaryChunk?: (filePath: string, offset: number, length: number) => Promise<{ base64: string; size: number } | null>;
  /** The font files in the vault's `.noteriv/fonts`, and what each one is. */
  listVaultFonts?: (vaultPath: string) => Promise<import("@/lib/vault-fonts").FontFile[]>;
  /** One of them as base64, by its path inside the folder. */
  readVaultFont?: (vaultPath: string, file: string) => Promise<string>;
  /** Shows the folder in the file manager, and makes it first when it is not there. */
  openVaultFonts?: (vaultPath: string) => Promise<void>;
  writeFile: (filePath: string, content: string) => Promise<boolean>;
  writeFileGuarded: (filePath: string, content: string, baseHash: string) => Promise<{
    status: "written" | "conflict" | "error";
    message?: string;
  }>;
  readDir: (dirPath: string) => Promise<FileEntry[]>;
  /**
   * Rename or move a file or folder and rewrite the links to it across the
   * vault. `open` lists the notes open in the app, with their unsaved text.
   */
  renameUpdatingLinks: (
    vaultPath: string,
    oldPath: string,
    newPath: string,
    open: { path: string; unsaved: string | null }[]
  ) => Promise<import("@/lib/link-updates").RenameLinksResult>;
  /** Move a file or folder to the system's trash. Rejects with the reason if it cannot. */
  trashSystem: (path: string) => Promise<void>;
  /** Every file in the vault, as paths inside it with "/" between folders. */
  listVaultFiles: (dir: string) => Promise<string[]>;
  /** Every folder in the vault, also the empty ones, as paths inside it with `/` between folders. */
  listVaultFolders: (dir: string) => Promise<string[]>;
  /** Search the vault. The query language is described in `src-tauri/src/search.rs`. */
  searchVault: (
    dir: string,
    query: string,
    options?: { caseSensitive?: boolean; sort?: import("@/lib/vault-search").SearchSort; exclude?: string[] }
  ) => Promise<import("@/lib/vault-search").VaultSearchResult>;
  /** Import notes exported from another app. The source must have been picked with showOpenDialog. */
  importNotes: (args: import("@/lib/importers").ImportRequest) => Promise<import("@/lib/importers").ImportOutcome>;
  /** Every note's frontmatter, tags, links and file details, in listing order. */
  vaultIndex: (dir: string) => Promise<import("@/lib/vault-index").RawNoteMeta[]>;
  /** The start of every HTML file in the vault, up to the end of its head. */
  htmlHeads?: (dir: string) => Promise<{ filePath: string; head: string }[]>;
  createFile: (filePath: string) => Promise<boolean>;
  deleteFile: (filePath: string) => Promise<boolean>;
  deleteDir: (dirPath: string) => Promise<boolean>;
  /** False, with nothing changed, when something else has the new name already. */
  rename: (oldPath: string, newPath: string) => Promise<boolean>;
  createDir: (dirPath: string) => Promise<boolean>;
  copyFile: (src: string, dest: string) => Promise<boolean>;
  writeBinaryFile: (filePath: string, base64: string) => Promise<boolean>;
  /** Add bytes to the end of a file that `writeBinaryFile` began. */
  appendBinaryFile?: (filePath: string, base64: string) => Promise<boolean>;
  applyKnowledgeChange: (change: {
    vaultId: string;
    vaultPath: string;
    targetPath: string;
    kind: "create" | "update";
    baseHash: string | null;
    content: string;
  }) => Promise<{
    status: "written" | "conflict" | "error";
    absolutePath: string;
    message?: string;
  }>;
  listKnowledgeFiles: (dirPath: string) => Promise<Array<{
    filePath: string;
    fileName: string;
    relativePath: string;
  }>>;

  // Vault management
  getConfig: () => Promise<AppConfig>;
  isSetupComplete: () => Promise<boolean>;
  getVaults: () => Promise<Vault[]>;
  getActiveVault: () => Promise<Vault | null>;
  createVault: (data: {
    name: string;
    vaultPath: string;
    gitRemote?: string;
    gitBranch?: string;
    autoSync?: boolean;
  }) => Promise<Vault>;
  /** The user's home folder, or null when the system does not say. */
  homeFolder: () => Promise<string | null>;
  /** The name a folder had as a vault, kept in the folder. Null when it has none. */
  vaultSavedName: (folder: string) => Promise<string | null>;
  /** Whether the app's menu entry can list the vaults (issue 174). Null where no app has such an entry: outside Linux, and in a Flatpak. */
  vaultMenuEntry: () => Promise<boolean | null>;
  /** Shows the icon in the system tray, or takes it away. Fails with the reason when there can be none. */
  showTrayIcon: (shown: boolean) => Promise<void>;
  /** Keeps a new vault's name in its folder, once the vault is set up. */
  keepVaultName: (id: string) => Promise<void>;
  updateVault: (id: string, updates: Partial<Vault>) => Promise<Vault | null>;
  /** Rejects when the vault's saved SelfHost key can't be removed; `force` removes the vault anyway. */
  deleteVault: (id: string, force?: boolean) => Promise<boolean>;
  setActiveVault: (id: string) => Promise<Vault | null>;

  // GitHub auth
  authSaveToken: (vaultId: string, token: string, username?: string) => Promise<boolean>;
  authHasToken: (vaultId: string) => Promise<boolean>;
  authRemoveToken: (vaultId: string) => Promise<boolean>;
  authValidateToken: (token: string) => Promise<GitHubUser>;
  authListRepos: (token: string, page?: number) => Promise<GitHubRepo[]>;
  authCreateRepo: (
    token: string,
    name: string,
    isPrivate?: boolean,
    description?: string
  ) => Promise<GitHubRepo>;
  authOpenTokenPage: () => Promise<boolean>;
  authGetUser: (vaultId: string) => Promise<GitHubUser | null>;

  // Git operations
  gitIsInstalled: () => Promise<boolean>;
  gitIsRepo: (dir: string) => Promise<boolean>;
  gitInit: (dir: string) => Promise<boolean>;
  gitSetRemote: (dir: string, url: string) => Promise<boolean>;
  gitStatus: (dir: string) => Promise<GitStatus>;
  gitSync: (dir: string, message?: string, vaultId?: string) => Promise<boolean>;
  gitPull: (dir: string, vaultId?: string) => Promise<boolean>;
  gitFetch: (dir: string, vaultId?: string) => Promise<boolean>;
  gitLog: (dir: string, count?: number) => Promise<GitLogEntry[]>;
  gitClone: (url: string, dir: string, vaultId?: string) => Promise<boolean>;
  gitFileLog: (dir: string, filePath: string) => Promise<GitLogEntry[]>;
  gitShowFile: (dir: string, filePath: string, hash: string, blob?: string) => Promise<string | null>;

  // Settings
  loadSettings: () => Promise<Record<string, any>>;
  saveSettings: (settings: Record<string, any>) => Promise<boolean>;

  saveHtmlDialog: (defaultPath: string) => Promise<string | null>;
  /** Where to write a .zip export, with ".zip" at the end. Null when the dialog is cancelled. */
  saveZipDialog?: (fileName: string) => Promise<string | null>;
  /** Pack a folder, the whole vault, or a note with the files it embeds. `leftOut` names what could not be packed. */
  exportZip?: (vaultPath: string, sourcePath: string, destPath: string) => Promise<{ ok: boolean; error: string | null; files: number; leftOut: string[] }>;

  // Shell
  openExternal: (url: string) => Promise<void>;
  // The AI chat (issue 132). A key can be saved and forgotten, never read.
  // `account` is Cloudflare's account ID or the address of a server of the
  // user's own ("" for the others): a key is kept for that server alone.
  aiKeyState?: (provider: string, account: string) => Promise<AiKeyState>;
  aiSaveKey?: (provider: string, account: string, key: string) => Promise<AiKeyState>;
  aiForgetKey?: (provider: string, account: string) => Promise<void>;
  aiModels?: (provider: string, account: string) => Promise<{ id: string; name: string | null }[]>;
  /** Asks a question. `onText` gets the answer's pieces as they come; what is returned has all of it. */
  aiChat?: (question: AiQuestion, onText: (text: string) => void) => Promise<AiAnswer>;
  aiStop?: (id: string) => Promise<void>;
  openPath: (filePath: string) => Promise<string>;
  /** Show a file or folder in the system's file manager, selected in its folder. */
  revealPath: (path: string) => Promise<void>;

  // Vault file watcher
  onVaultChanged: (callback: (filePath: string) => void) => () => void;

  /**
   * What is on the clipboard, for a paste event that arrived with nothing in
   * it, as it does on Linux with WebKitGTK 2.50 when the clipboard holds a
   * picture: the text if there is any, else the picture as base64 PNG.
   * Answered once, and only right after the paste keys were pressed in this
   * window; otherwise, and on other systems, the answer is null.
   */
  takeClipboardPaste?: () => Promise<{ text: string } | { image: string } | null>;
  /** The clipboard, for Paste in a note's right-click menu; Linux only, null elsewhere. */
  takeMenuPaste?: () => Promise<{ text: string } | { image: string } | null>;
  /** Zoom this window's page to a percentage (50 to 300). */
  setInterfaceZoom?: (percent: number) => Promise<void>;

  /**
   * Files dragged onto this window from outside the app. On Linux and macOS
   * the app takes these drops itself, so the page gets no "drop" event for
   * them. `paths` comes with "enter" and "drop"; `x` and `y` are in the
   * platform's own units (`dropPoint` in `lib/image-insert.ts` turns them
   * into page coordinates). On Windows nothing is reported: the page gets
   * the "drop" event itself (`lib/outside-drops.ts`).
   */
  onFileDrag?: (
    callback: (event: { type: "enter" | "over" | "drop" | "leave"; paths: string[]; x: number; y: number }) => void
  ) => () => void;

  // Web Clipper
  clipperGetPort: () => Promise<number>;
  clipperSetEnabled: (enabled: boolean) => Promise<void>;
  onClipperClipped: (callback: (filePath: string) => void) => () => void;

  // Web reader
  /** Fetch a web page's HTML for the reader. A failure is a result with `ok` false, not a rejection. */
  webFetchPage: (url: string) => Promise<import("@/lib/web-reader").WebPage>;
  /** A picture on the web, to store in a note. A failure is an answer too, with a sentence in `error`. */
  webFetchImage: (url: string) => Promise<{ ok: boolean; error: string | null; mime: string; base64: string }>;

  // Updater
  /** `canInstall` is false for a copy that cannot replace itself (a .deb, an .rpm, a build from source). */
  updaterCheck: () => Promise<{ available: boolean; version?: string; releaseDate?: string; releaseNotes?: string; error?: string; canInstall?: boolean }>;
  /** Downloads the update and installs it. `error` says why when it could not. */
  updaterDownload: () => Promise<{ ok: boolean; error?: string }>;
  updaterInstall: () => Promise<void>;
  updaterGetVersion: () => Promise<string>;
  updaterIsManaged: () => Promise<boolean>;
  onUpdaterUpdateAvailable: (callback: (data: { version: string; releaseDate?: string; releaseNotes?: string }) => void) => () => void;
  onUpdaterUpdateNotAvailable: (callback: () => void) => () => void;
  onUpdaterDownloadProgress: (callback: (data: { percent: number; bytesPerSecond: number; transferred: number; total: number }) => void) => () => void;
  onUpdaterUpdateDownloaded: (callback: (data: { version: string }) => void) => () => void;
  onUpdaterError: (callback: (data: { message: string }) => void) => () => void;

  // SelfHost secrets never go through settings, workspace or plugin storage.
  selfHostInfo: (id: string) => Promise<SelfHostInfo | null>;
  selfHostGenerate: (device: boolean) => Promise<[secret: string, hash: string]>;
  selfHostLink: (args: { vaultId: string; url: string; token: string; key: string; create: boolean; remember: boolean }) => Promise<SelfHostInfo>;
  selfHostDisconnect: (id: string) => Promise<void>;
  selfHostReveal: (id: string) => Promise<string | null>;
  selfHostHistory: (id: string, before?: number) => Promise<SelfHostRevision[]>;
  selfHostRestore: (id: string, revision: number) => Promise<string | null>;

  // Sync providers
  syncProviderSync: (vaultPath: string, providerType: string, config: Record<string, any>) => Promise<{
    revision?: number;
    pushed: number;
    pulled: number;
    deleted: number;
    conflicts: number;
    /** One entry per conflict. `copyPath` is null when the copy is not in the vault. */
    conflictCopies: { note: string; copy: string; copyPath: string | null }[];
    /** Set when some files could not be synced; the rest of the result still stands. */
    error: string | null;
  }>;
  syncProviderTest: (providerType: string, config: Record<string, any>, vaultPath?: string) => Promise<{ ok: boolean; error?: string }>;
  /** The secret access key of a vault's S3 storage. It can be saved and forgotten, never read. */
  s3KeyState?: (vaultId: string) => Promise<StoredKeyState>;
  s3SaveKey?: (vaultId: string, key: string) => Promise<StoredKeyState>;
  s3ForgetKey?: (vaultId: string) => Promise<void>;

  // Search / file listing
  searchInFiles: (dir: string, query: string) => Promise<{
    filePath: string;
    fileName: string;
    line: number;
    text: string;
  }[]>;
  listAllFiles: (dir: string) => Promise<{
    filePath: string;
    fileName: string;
    relativePath: string;
  }[]>;
  getFileStats: (dir: string) => Promise<{
    filePath: string;
    fileName: string;
    relativePath: string;
    mtimeMs: number;
    birthtimeMs: number;
  }[]>;

  // Menu events
  onMenuSave: (callback: () => void) => () => void;
  onMenuSaveAs: (callback: () => void) => () => void;
  onMenuNewFile: (callback: () => void) => () => void;
  onMenuOpenFile: (callback: () => void) => () => void;
  onMenuOpenFolder: (callback: () => void) => () => void;
  onMenuSettings: (callback: () => void) => () => void;
}

// Extend Window with electronAPI
interface Window {
  electronAPI: ElectronAPI;
  /** Set by the backend in a pop-out window: the note that window shows. */
  __NOTERIV_POPOUT__?: { path: string };
}
