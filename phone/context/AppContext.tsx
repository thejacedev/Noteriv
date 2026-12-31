import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AppSettings, Vault, WorkspaceState, FileEntry } from '@/types';
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from '@/lib/settings';
import * as VaultOps from '@/lib/vault';
import * as FS from '@/lib/file-system';
import * as GitSync from '@/lib/provider-sync';
import * as Deleted from '@/lib/deleted-notes';
import { NoteSession } from '@/lib/note-session';
import { notePaths, remainingSwipePaths, sameFileUri, sortFiles } from '@/lib/file-sort';
import { beforeNoteSave, createdDates, dateFolder, loadCreatedDates, withCreatedDates } from '@/lib/created-dates';
import { keepConflictCopy, vaultFileUri, vaultRelativePath } from '@/lib/sync-state';
import { gitSyncStatus, trackGitSync, type OnProgress } from '@/lib/sync-progress';
import * as WebDav from '@/lib/webdav-sync';
import * as SelfHost from '@/lib/selfhost-sync';
import { writeWhole } from '@/lib/write-whole';
import type { Config } from '@/lib/selfhost-core';

type SelfHostAction = 'disconnect' | { config: Config; create: boolean };
type SelfHostStatus = { busy: boolean; message: string; error?: boolean };

/** The sync timers tick this often. */
const SYNC_TICK_MS = 5_000;
/** A vault syncs with its WebDAV folder every this many ticks: once a minute. */
const WEBDAV_EVERY_TICKS = 12;

interface AppContextType {
  // Vault
  vault: Vault | null;
  vaults: Vault[];
  switchVault: (id: string) => Promise<void>;
  createVault: (name: string) => Promise<Vault>;
  deleteVault: (id: string) => Promise<void>;
  refreshVaults: () => Promise<void>;

  // Settings
  settings: AppSettings;
  updateSettings: (updates: Partial<AppSettings>) => Promise<void>;

  // Workspace
  workspace: WorkspaceState;
  updateWorkspace: (updates: Partial<WorkspaceState>) => void;

  // File operations
  currentFile: string | null;
  content: string;
  setCurrentFile: (path: string | null, preserveSwipeOrder?: boolean) => void;
  setContent: (content: string) => void;
  saveFile: () => Promise<boolean>;
  /** Write the open note if it has unsaved text. True when nothing is left unsaved. */
  flushFile: () => boolean;
  files: FileEntry[];
  swipeNotePaths: string[];
  refreshFileEntry: (path: string) => void;
  /**
   * Move a note or a folder of the open vault to its trash, give it another
   * name, or put it back from the trash: false when it could not be done.
   * Every screen does it through these, as Git sync deletes on the remote
   * only what was deleted here (lib/deleted-notes.ts).
   */
  trashEntry: (path: string) => Promise<boolean>;
  renameEntry: (path: string, newName: string) => Promise<boolean>;
  restoreEntry: (trashedPath: string) => Promise<boolean>;
  currentDir: string;
  setCurrentDir: (dir: string) => void;
  refreshFiles: () => void;

  /**
   * Run a Git sync that a screen asks for (connecting a remote, "Sync Now"),
   * after any sync that is already running and with the automatic ones held
   * off until it ends. `work` passes `onProgress` on to the sync, whose
   * progress and outcome then show for the open vault (lib/sync-progress.ts).
   */
  syncGit: (work: (onProgress: OnProgress) => Promise<GitSync.SyncResult>) => Promise<GitSync.SyncResult>;

  // WebDAV sync
  /** Sync a vault with a WebDAV folder now, after any sync that is already running. Throws when the server cannot be used. */
  syncWebDav: (vault: WebDav.SyncedVault, cfg: WebDav.WebDavConfig) => Promise<WebDav.Outcome>;
  /** Ask for the open vault's WebDAV sync to run soon instead of at its next turn. */
  requestWebDavSync: () => void;
  syncSelfHost: (vault: Vault, action?: SelfHostAction) => Promise<void>;
  selfHostStatus: Record<string, SelfHostStatus>;

  // Setup
  setupComplete: boolean;
  completeSetup: () => Promise<void>;

  // State
  isLoading: boolean;
  isDirty: boolean;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [vault, setVault] = useState<Vault | null>(null);
  const [vaults, setVaults] = useState<Vault[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [workspace, setWorkspace] = useState<WorkspaceState>({
    openTabs: [],
    activeTab: null,
    expandedFolders: [],
    viewMode: 'edit',
    bookmarks: [],
  });
  const [currentFile, setCurrentFileState] = useState<string | null>(null);
  const [content, setContentState] = useState('');
  const [directoryEntries, setFiles] = useState<FileEntry[]>([]);
  const files = useMemo(() => sortFiles(directoryEntries, settings.fileSortMode), [directoryEntries, settings.fileSortMode]);
  const [swipeOrder, setSwipeOrder] = useState<string[]>([]);
  const swipeNotePaths = useMemo(() => remainingSwipePaths(swipeOrder, directoryEntries), [swipeOrder, directoryEntries]);
  const [currentDir, setCurrentDirState] = useState('');
  const [setupComplete, setSetupComplete] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isDirty, setIsDirty] = useState(false);
  const autoSaveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSyncTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasPulledOnOpen = useRef(false);
  // A sync can outlast a tick of the timers; never run two at once.
  const syncInFlight = useRef(false);
  const [selfHostStatus, setSelfHostStatus] = useState<Record<string, SelfHostStatus>>({});
  // The sync timers outlive renders, so they read the open folder through a ref.
  const currentDirRef = useRef(currentDir);
  const vaultIdRef = useRef<string | null>(null);
  const vaultPathRef = useRef<string | null>(null);
  /** The created dates the app keeps for the open vault, once they are loaded. */
  const openVaultDates = useCallback(() => (vaultPathRef.current ? createdDates(vaultPathRef.current) : undefined), []);
  const refreshFiles = useCallback(() => {
    const dir = currentDirRef.current;
    const listed = dir ? FS.readDir(dir, true) : [];
    const dates = openVaultDates();
    setFiles(dates ? withCreatedDates(dates, listed) : listed);
    if (!dir || !dates) return;
    // Files listed for the first time get their dates, which can take a read of each.
    void dateFolder(dates, dir, listed).then((changed) => {
      if (changed && currentDirRef.current === dir) setFiles((shown) => withCreatedDates(dates, shown));
    }).catch(() => {});
  }, [openVaultDates]);
  const refreshFileEntry = useCallback((path: string) => {
    const dir = currentDirRef.current;
    if (!dir) return;
    const read = FS.readFileEntry(path);
    if (!read) return;
    const dates = openVaultDates();
    const entry = dates ? withCreatedDates(dates, [read])[0] : read;
    // The editor's path can be the decoded form of the URI the list holds
    // ("My note.md" for "My%20note.md"). Both name one file, so its row is
    // updated in place and keeps the list's URI instead of being listed twice.
    const uri = vaultFileUri(dir, entry.name);
    if (!sameFileUri(uri, path)) return; // not in the folder the list shows
    setFiles((previous) => {
      const index = previous.findIndex((file) => sameFileUri(file.path, path));
      if (index < 0) return [...previous, { ...entry, path: uri }];
      const next = [...previous];
      next[index] = { ...entry, path: previous[index].path };
      return next;
    });
  }, [openVaultDates]);
  const setCurrentDir = useCallback((dir: string) => {
    currentDirRef.current = dir;
    setSwipeOrder([]);
    setCurrentDirState(dir);
    refreshFiles();
  }, [refreshFiles]);
  useEffect(() => {
    vaultIdRef.current = vault?.id ?? null;
    vaultPathRef.current = vault?.path ?? null;
    if (!vault?.path) return;
    // The list may already show the vault, without the dates: show it again once they are loaded.
    let open = true;
    loadCreatedDates(vault.path).then(() => { if (open) refreshFiles(); }).catch(() => {});
    return () => { open = false; };
  }, [vault?.id, vault?.path, refreshFiles]);
  /** Set while the open vault syncs over WebDAV: makes its next sync due at once. */
  const wakeWebDav = useRef<(() => void) | null>(null);

  // The open note's latest text lives outside React state. A timer, the back
  // button or a sync runs with the state of an older render, and used to save
  // the text of that render: auto-save wrote the note as it was after the
  // first keystroke and then marked it saved. Every save goes through here.
  const [note] = useState(() => new NoteSession(writeWhole));
  /** A note the app has no created date for yet gets the one it has before this save. */
  const dateBeforeSave = useCallback(() => {
    if (note.file) beforeNoteSave(openVaultDates(), note.file, note.content);
  }, [note, openVaultDates]);

  const flushFile = useCallback((): boolean => {
    const wasDirty = note.dirty;
    if (wasDirty) dateBeforeSave();
    const ok = note.flush();
    setIsDirty(note.dirty);
    if (wasDirty && ok && note.file) refreshFileEntry(note.file);
    return ok;
  }, [note, refreshFileEntry, dateBeforeSave]);

  /**
   * After a sync pulled: if it replaced the open note's file, show the new
   * text. If the editor has unsaved text by then, that text stays and the
   * pulled version is kept beside the note as a conflict copy, the way sync
   * itself keeps both.
   */
  const takeOpenNoteFromDisk = useCallback(async (vaultPath: string) => {
    const file = note.file;
    if (!file) return;
    const onDisk = await FS.readFile(file);
    if (note.file !== file) return; // another note was opened meanwhile
    const change = note.reconcile(onDisk);
    if (change === 'reloaded') {
      setContentState(note.content);
      setIsDirty(false);
    } else if (change === 'conflict' && onDisk !== null) {
      await keepConflictCopy(vaultPath, vaultRelativePath(vaultPath, file), onDisk).catch((err) => {
        console.warn('[Noteriv] Conflict copy failed:', err);
      });
    }
  }, [note]);

  // Initialize
  useEffect(() => {
    (async () => {
      const [loadedSettings, complete, loadedVaults] = await Promise.all([
        loadSettings(),
        VaultOps.isSetupComplete(),
        VaultOps.getVaults(),
      ]);
      setSettings(loadedSettings);
      setSetupComplete(complete);
      setVaults(loadedVaults);

      if (complete && loadedVaults.length > 0) {
        const active = await VaultOps.getActiveVault();
        if (active) {
          setVault(active);
          setCurrentDir(active.path);
          const ws = await VaultOps.loadWorkspace(active.id);
          setWorkspace(ws);
        }
      }
      setIsLoading(false);
    })();
  }, [setCurrentDir]);

  // Auto-save
  useEffect(() => {
    if (autoSaveTimer.current) clearInterval(autoSaveTimer.current);
    if (settings.autoSaveInterval > 0 && currentFile) {
      autoSaveTimer.current = setInterval(() => {
        flushFile();
      }, settings.autoSaveInterval * 1000);
    }
    return () => {
      if (autoSaveTimer.current) clearInterval(autoSaveTimer.current);
    };
  }, [settings.autoSaveInterval, currentFile, flushFile]);

  // Save workspace on changes
  useEffect(() => {
    if (vault) {
      VaultOps.saveWorkspace(vault.id, workspace);
    }
  }, [workspace, vault]);

  /**
   * Show what a Git sync changed. Pulled changes include notes deleted on
   * the remote; refresh so the list doesn't keep offering a note that no
   * longer exists. A newer version of the open note has to reach the editor
   * too, or the next edit would write the old text back over it. Notes that
   * got the dates of their commits move in the date orders.
   */
  const showGitChanges = useCallback(async (result: GitSync.SyncResult, vaultPath: string | null | undefined) => {
    if (result.pulled > 0 && vaultPath) await takeOpenNoteFromDisk(vaultPath);
    if (result.pulled > 0 || result.dated) refreshFiles();
  }, [takeOpenNoteFromDisk, refreshFiles]);

  // Whether Git syncs send deletions, read by each as it starts: turning it
  // on or off does not restart the timer. Settings are loaded before the
  // vault opens, so the pull when it opens reads the saved choice.
  const sendDeletions = useRef(settings.gitSyncDeletions);
  useEffect(() => {
    sendDeletions.current = settings.gitSyncDeletions;
  }, [settings.gitSyncDeletions]);

  // Auto-pull from the configured forge when vault opens.
  useEffect(() => {
    if (!vault?.gitRemote || vault.selfHost || hasPulledOnOpen.current) return;
    hasPulledOnOpen.current = true;

    (async () => {
      // A sync that is still running, as one of the vault that was just left,
      // goes first. With auto-sync off no later one would pull this vault.
      const asked = Date.now();
      while (syncInFlight.current) await new Promise((resolve) => setTimeout(resolve, 250));
      // Meanwhile the vault may have been left, or synced by the settings screen, which just connected it.
      if (vaultIdRef.current !== vault.id || (gitSyncStatus.get().last[vault.id]?.at ?? 0) >= asked) return;
      syncInFlight.current = true;
      try {
        const token = await GitSync.getVaultToken(vault.id);
        if (!token) return;
        console.log('[Noteriv] Auto-pulling from remote...');
        const result = await trackGitSync(vault.id, (onProgress) => GitSync.pull(vault.path, token, vault.gitRemote!, vault.gitBranch || undefined, vault.gitProvider, onProgress, { sendDeletions: sendDeletions.current }));
        console.log(`[Noteriv] Pull complete: ${result.pulled} files, ${result.errors.length} errors`);
        await showGitChanges(result, vault.path);
      } catch (err) {
        console.warn('[Noteriv] Auto-pull failed:', err);
      } finally {
        syncInFlight.current = false;
      }
    })();
  }, [vault?.id, vault?.gitRemote, vault?.gitBranch, vault?.gitProvider, vault?.path, vault?.selfHost, showGitChanges]);

  /**
   * Sync with the Git remote (pull, and push what changed) once the time
   * chosen in settings has passed since the last Git sync of the vault ended,
   * every 5 seconds unless settings say otherwise, or never when they say
   * off. The time is counted in ticks from the first tick after that sync,
   * whatever started it: Sync Now, or the pull when the vault opened, puts
   * the next one off too.
   */
  const gitSyncEvery = settings.gitSyncSeconds * 1000;
  useEffect(() => {
    if (autoSyncTimer.current) {
      clearInterval(autoSyncTimer.current);
      autoSyncTimer.current = null;
    }

    if (!vault?.gitRemote || vault.selfHost || gitSyncEvery <= 0) return;

    let waited = 0;
    let lastSeen = gitSyncStatus.get().last[vault.id];
    autoSyncTimer.current = setInterval(async () => {
      if (syncInFlight.current) return;
      const last = gitSyncStatus.get().last[vault.id];
      if (last !== lastSeen) {
        lastSeen = last;
        waited = 0;
      }
      waited += SYNC_TICK_MS;
      if (waited < gitSyncEvery) return;
      syncInFlight.current = true;
      try {
        const token = await GitSync.getVaultToken(vault.id);
        if (!token) return;
        // Sync compares what is on disk, so the open note's latest text goes
        // there first.
        flushFile();
        const result = await trackGitSync(vault.id, (onProgress) => GitSync.sync(vault.path, token, vault.gitRemote!, vault.gitBranch || undefined, vault.gitProvider, onProgress, { sendDeletions: sendDeletions.current }));
        if (result.errors.length > 0) {
          console.warn('[Noteriv] Sync errors:', result.errors);
        }
        await showGitChanges(result, vault.path);
      } catch {
      } finally {
        syncInFlight.current = false;
      }
    }, SYNC_TICK_MS);

    return () => {
      if (autoSyncTimer.current) {
        clearInterval(autoSyncTimer.current);
        autoSyncTimer.current = null;
      }
    };
  }, [vault?.id, vault?.gitRemote, vault?.gitBranch, vault?.gitProvider, vault?.path, vault?.selfHost, gitSyncEvery, flushFile, showGitChanges]);

  /**
   * A Git sync that a screen asks for. It takes its turn like every other
   * sync. Until 1.2.0 the settings screen synced on its own while the pull of
   * a vault that had just got its remote, and then the automatic sync, ran
   * beside it: two syncs of one vault each uploaded the notes the other was
   * uploading, the server turned one of them down ("A file with this name
   * already exists"), and the screen read "Sync failed" right after a remote
   * was connected, though every note had arrived.
   *
   * `work` may also save the remote on the vault first: the automatic syncs
   * it sets off then find this one running and leave the vault alone.
   */
  const syncGit = useCallback(async (work: (onProgress: OnProgress) => Promise<GitSync.SyncResult>): Promise<GitSync.SyncResult> => {
    while (syncInFlight.current) await new Promise((resolve) => setTimeout(resolve, 250));
    syncInFlight.current = true;
    try {
      // Sync compares what is on disk, so the open note's latest text goes there first.
      flushFile();
      const vaultId = vaultIdRef.current;
      const result = vaultId ? await trackGitSync(vaultId, work) : await work(() => {});
      await showGitChanges(result, vaultPathRef.current);
      return result;
    } finally {
      syncInFlight.current = false;
    }
  }, [flushFile, showGitChanges]);

  /**
   * One WebDAV sync of a vault. Only one sync of any kind runs at a time:
   * with `wait` this one takes its turn after the one that is running, and
   * without it gives up (null) so a timer can try again at its next tick.
   */
  const runWebDav = useCallback(async (target: WebDav.SyncedVault, cfg: WebDav.WebDavConfig, wait: boolean): Promise<WebDav.Outcome | null> => {
    while (syncInFlight.current) {
      if (!wait) return null;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    syncInFlight.current = true;
    try {
      // Sync compares what is on disk, so the open note's latest text goes there first.
      flushFile();
      const outcome = await WebDav.syncVault(target, cfg);
      // A note that was replaced, trashed or copied may be the one that is
      // open, or one the list shows.
      if (vaultIdRef.current === target.id && outcome.pulled + outcome.deleted + outcome.conflicts > 0) {
        await takeOpenNoteFromDisk(target.path);
        refreshFiles();
      }
      return outcome;
    } finally {
      syncInFlight.current = false;
    }
  }, [flushFile, takeOpenNoteFromDisk, refreshFiles]);

  // WebDAV sync: when the vault opens, then once a minute while the app is open.
  const davVaultId = vault?.id;
  const davVaultPath = vault?.path;
  const davUrl = vault?.selfHost ? undefined : vault?.webdav?.url;
  const davUsername = vault?.webdav?.username;
  const davRemotePath = vault?.webdav?.remotePath;
  const davCertificate = vault?.webdav?.clientCertificate ?? null;
  useEffect(() => {
    if (!davVaultId || !davVaultPath || !davUrl) return;
    const target: WebDav.SyncedVault = {
      id: davVaultId,
      path: davVaultPath,
      webdav: {
        url: davUrl,
        username: davUsername ?? '',
        remotePath: davRemotePath ?? '/',
        ...(davCertificate ? { clientCertificate: davCertificate } : {}),
      },
    };
    let due = true;
    let ticks = 0;
    let stopped = false;

    const attempt = async () => {
      if (stopped || !due) return;
      try {
        // Read each time, so a changed password is used from the next sync on.
        const cfg = await WebDav.vaultConfig(target);
        if (stopped || !cfg || syncInFlight.current) return;
        // Whatever happens next, the following try is a full turn away: a
        // server that cannot be reached is not asked again every few seconds.
        due = false;
        ticks = 0;
        const outcome = await runWebDav(target, cfg, false);
        if (outcome === null) due = true;
        else if (outcome.errors.length > 0) console.warn('[Noteriv] WebDAV sync errors:', outcome.errors);
      } catch (err) {
        console.warn('[Noteriv] WebDAV sync failed:', err);
      }
    };

    attempt();
    const timer = setInterval(() => {
      ticks += 1;
      if (ticks >= WEBDAV_EVERY_TICKS) due = true;
      attempt();
    }, SYNC_TICK_MS);
    wakeWebDav.current = () => {
      due = true;
      attempt();
    };

    return () => {
      stopped = true;
      clearInterval(timer);
      wakeWebDav.current = null;
    };
  }, [davVaultId, davVaultPath, davUrl, davUsername, davRemotePath, davCertificate, runWebDav]);

  const syncWebDav = useCallback(async (target: WebDav.SyncedVault, cfg: WebDav.WebDavConfig): Promise<WebDav.Outcome> => {
    return (await runWebDav(target, cfg, true)) as WebDav.Outcome;
  }, [runWebDav]);

  const requestWebDavSync = useCallback(() => {
    wakeWebDav.current?.();
  }, []);

  const refreshVaults = useCallback(async () => {
    const v = await VaultOps.getVaults();
    setVaults(v);
    // Also refresh the active vault in case its properties changed
    const active = await VaultOps.getActiveVault();
    if (active) setVault(active);
  }, []);

  // Use the same lock as Git and WebDAV. Even a partially completed download
  // can have changed the open file, so reconcile it on both success and error.
  const syncSelfHost = useCallback(async (target: Vault, action?: SelfHostAction) => {
    const status = (value: SelfHostStatus) => setSelfHostStatus(old => ({ ...old, [target.id]: value }));
    while (syncInFlight.current) await new Promise(resolve => setTimeout(resolve, 250));
    syncInFlight.current = true;
    status({ busy: true, message: 'Syncing…' });
    try {
      if (action === 'disconnect') {
        await SelfHost.disconnect(target);
        await refreshVaults();
        status({ busy: false, message: '' });
        return;
      }
      if (target.id === vaultIdRef.current && !flushFile()) throw new Error('Save the open note before syncing.');
      if (action) {
        target = await SelfHost.link(target, action.config, action.create);
        await refreshVaults();
      }
      const result = await SelfHost.sync(target);
      const changes = [result.pushed + ' uploaded', result.pulled + ' downloaded', result.deleted + ' deleted'];
      if (result.conflicts) changes.push(result.conflicts + ' conflict copies');
      let message = 'Revision ' + result.revision + ' · ' + changes.join(', ') + ' · ' + new Date().toLocaleTimeString();
      // Files left out are said every time, as on the desktop, until they are renamed or made smaller.
      const left = result.skipped.length;
      if (left) message += ' · ' + (left === 1 ? '1 file' : left + ' files') + ' could not be synced. ' + result.skipped[0];
      status({ busy: false, error: left > 0, message });
    } catch (error) {
      status({ busy: false, error: true, message: error instanceof Error ? error.message : 'Could not sync.' });
    } finally {
      try {
        if (target.id === vaultIdRef.current && action !== 'disconnect') {
          await takeOpenNoteFromDisk(target.path);
          refreshFiles();
        }
      } finally {
        syncInFlight.current = false;
      }
    }
  }, [flushFile, refreshVaults, takeOpenNoteFromDisk, refreshFiles]);

  // Sync all linked vaults in turn, including those not currently on screen.
  // An offline vault must not block the others on every subsequent timer tick.
  useEffect(() => {
    const linked = vaults.filter(v => v.selfHost);
    if (!linked.length) return;
    let stopped = false;
    let running = false;
    async function cycle() {
      if (running || stopped) return;
      running = true;
      try {
        for (const target of linked) {
          if (stopped) break;
          if (!syncInFlight.current) await syncSelfHost(target);
        }
      } finally {
        running = false;
      }
    }
    void cycle();
    const timer = setInterval(cycle, 60_000);
    return () => { stopped = true; clearInterval(timer); };
  }, [vaults, syncSelfHost]);

  const switchVault = useCallback(async (id: string) => {
    // Save current workspace
    if (vault) {
      await VaultOps.saveWorkspace(vault.id, workspace);
    }
    await VaultOps.setActiveVault(id);
    const v = await VaultOps.getActiveVault();
    if (v) {
      hasPulledOnOpen.current = false; // Reset so new vault triggers pull
      flushFile();
      note.open(null, '');
      setVault(v);
      setCurrentDir(v.path);
      setCurrentFileState(null);
      setContentState('');
      setIsDirty(false);
      const ws = await VaultOps.loadWorkspace(v.id);
      setWorkspace(ws);
    }
  }, [vault, workspace, note, flushFile, setCurrentDir]);

  const createVaultFn = useCallback(async (name: string) => {
    const v = await VaultOps.createVault(name);
    await refreshVaults();
    setVault(v);
    setCurrentDir(v.path);
    const ws = await VaultOps.loadWorkspace(v.id);
    setWorkspace(ws);
    return v;
  }, [refreshVaults, setCurrentDir]);

  const deleteVaultFn = useCallback(async (id: string) => {
    await VaultOps.deleteVault(id);
    await refreshVaults();
    if (vault?.id === id) {
      const remaining = await VaultOps.getVaults();
      if (remaining.length > 0) {
        await switchVault(remaining[0].id);
      } else {
        setVault(null);
        setCurrentDir('');
      }
    }
  }, [vault, refreshVaults, switchVault, setCurrentDir]);

  const updateSettingsFn = useCallback(async (updates: Partial<AppSettings>) => {
    // Turned on, Sync deletions counts from then on: what is still waiting from before, in any vault, is not sent.
    if (updates.gitSyncDeletions !== undefined && updates.gitSyncDeletions !== settings.gitSyncDeletions) {
      for (const each of await VaultOps.getVaults()) await Deleted.clearDeletedNotes(each.path);
    }
    const next = { ...settings, ...updates };
    setSettings(next);
    await saveSettings(next);
  }, [settings]);

  const updateWorkspace = useCallback((updates: Partial<WorkspaceState>) => {
    setWorkspace((prev) => ({ ...prev, ...updates }));
  }, []);

  const setCurrentFile = useCallback(async (path: string | null, preserveSwipeOrder = false) => {
    // The note being left is saved first. Opening the note that is already
    // open means "read it again" (a snapshot was just restored over it), so
    // its unsaved text must not be written back over the file.
    if (path !== note.file) {
      // A new editor entry captures the visible order before its first save.
      // Route replacements made by swiping carry this order across notes.
      if (!preserveSwipeOrder) setSwipeOrder(path ? notePaths(files) : []);
      flushFile();
    }

    setCurrentFileState(path);
    if (path) {
      // A note made again under the name of a deleted one is not to be deleted.
      if (vaultPathRef.current) (await Deleted.loadDeletedNotes(vaultPathRef.current)).settle();
      const fileContent = await FS.readFile(path);
      note.open(path, fileContent ?? '');
      setContentState(note.content);
      setIsDirty(false);
      // Update open tabs
      setWorkspace((prev) => {
        const tabs = prev.openTabs.includes(path)
          ? prev.openTabs
          : [...prev.openTabs, path];
        return { ...prev, openTabs: tabs, activeTab: path };
      });
    } else {
      note.open(null, '');
      setContentState('');
      setIsDirty(false);
    }
  }, [note, flushFile, files]);

  const setContent = useCallback((newContent: string) => {
    note.edit(newContent);
    setContentState(newContent);
    setIsDirty(true);
  }, [note]);

  const saveFile = useCallback(async (): Promise<boolean> => {
    dateBeforeSave();
    const ok = note.save();
    setIsDirty(note.dirty);
    if (ok && note.file) refreshFileEntry(note.file);
    return ok;
  }, [note, refreshFileEntry, dateBeforeSave]);

  /** Where the open vault syncs, when what is deleted in it is to be deleted there too. */
  const sendsTo = useCallback((): Deleted.SendsTo => (
    sendDeletions.current && vault?.gitRemote && !vault.selfHost ? { remote: vault.gitRemote, branch: vault.gitBranch || undefined } : null
  ), [vault]);

  const trashEntry = useCallback(async (path: string) => (vault ? Deleted.trashEntry(vault.path, path, sendsTo()) : false), [vault, sendsTo]);

  const renameEntry = useCallback(async (path: string, newName: string): Promise<boolean> => {
    if (!vault || !(await Deleted.renameEntry(vault.path, path, newName, sendsTo()))) return false;
    // The created dates go with the note, or with the notes in the folder.
    const dates = createdDates(vault.path);
    dates?.renamed(path, newName);
    dates?.save();
    return true;
  }, [vault, sendsTo]);

  const restoreEntry = useCallback(async (trashedPath: string) => (vault ? Deleted.restoreEntry(vault.path, trashedPath) : false), [vault]);

  const completeSetup = useCallback(async () => {
    await VaultOps.setSetupComplete();
    setSetupComplete(true);
    // Re-read vault from storage so gitRemote etc. are picked up
    const active = await VaultOps.getActiveVault();
    if (active) setVault(active);
  }, []);

  return (
    <AppContext.Provider
      value={{
        vault,
        vaults,
        switchVault,
        createVault: createVaultFn,
        deleteVault: deleteVaultFn,
        refreshVaults,
        settings,
        updateSettings: updateSettingsFn,
        workspace,
        updateWorkspace,
        currentFile,
        content,
        setCurrentFile,
        setContent,
        saveFile,
        flushFile,
        files,
        swipeNotePaths,
        refreshFileEntry,
        trashEntry,
        renameEntry,
        restoreEntry,
        currentDir,
        setCurrentDir,
        refreshFiles,
        syncGit,
        syncWebDav,
        requestWebDavSync,
        syncSelfHost,
        selfHostStatus,
        setupComplete,
        completeSetup,
        isLoading,
        isDirty,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
