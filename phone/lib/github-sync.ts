import { CommitTimes, historyOf, NO_COMMITS, type FileHistory, type HistoryAnswer } from '@/lib/commit-times';
import { clearDeletedNotes, deletionsToSend, sendDeletions } from '@/lib/deleted-notes';
import * as FS from '@/lib/file-system';
import { fetchInTime, NoAnswer, ServerReach, type Answer } from '@/lib/in-time';
import type { OnProgress } from '@/lib/sync-progress';
import {
  agree,
  contentHash,
  forget,
  keepConflictCopy,
  loadSyncState,
  notesHere,
  nothingToPull,
  pullAction,
  readNote,
  saveSyncState,
  type PullAction,
  type SyncOptions,
  type SyncState,
  shouldDeleteLocal,
  takeRemote,
  unchangedOnServer,
  vaultFileUri,
  vaultRelativePath,
} from '@/lib/sync-state';

// --- Types ---

export interface SyncResult {
  pulled: number;
  pushed: number;
  errors: string[];
  /** Files already on the phone, not written by this sync, that were given the dates of their commits (see lib/commit-times.ts). */
  dated?: number;
  /** The server could not be reached, and the sync stopped there; the next one tries again (ServerReach in lib/in-time.ts). */
  unreachable?: boolean;
}

interface GitHubTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  sha: string;
  size?: number;
  url: string;
}

interface GitHubFileContent {
  name: string;
  path: string;
  sha: string;
  size: number;
  content: string;
  encoding: string;
}

// --- Base64 helpers for React Native ---

function base64Encode(str: string): string {
  // Works in RN / Hermes via global btoa polyfill or manual encoding
  if (typeof btoa === 'function') {
    // btoa works on latin1, so encode UTF-8 manually
    const utf8 = encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, p1) =>
      String.fromCharCode(parseInt(p1, 16))
    );
    return btoa(utf8);
  }
  // Fallback: manual base64
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes = new TextEncoder().encode(str);
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    result += chars[b0 >> 2];
    result += chars[((b0 & 3) << 4) | (b1 >> 4)];
    result += i + 1 < bytes.length ? chars[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    result += i + 2 < bytes.length ? chars[b2 & 63] : '=';
  }
  return result;
}

function base64Decode(b64: string): string {
  if (typeof atob === 'function') {
    const latin1 = atob(b64);
    return decodeURIComponent(
      latin1
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
  }
  // Fallback
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const cleaned = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    const a = chars.indexOf(cleaned[i]);
    const b = chars.indexOf(cleaned[i + 1]);
    const c = chars.indexOf(cleaned[i + 2]);
    const d = chars.indexOf(cleaned[i + 3]);
    bytes.push((a << 2) | (b >> 4));
    if (c !== -1) bytes.push(((b & 15) << 4) | (c >> 2));
    if (d !== -1) bytes.push(((c & 3) << 6) | d);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

// --- Remote URL parsing ---

export function parseRemote(url: string): { owner: string; repo: string } | null {
  // Handle HTTPS: https://github.com/owner/repo.git or https://github.com/owner/repo
  const httpsMatch = url.match(/github\.com\/([^/]+)\/([^/.]+)/);
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }
  // Handle SSH: git@github.com:owner/repo.git
  const sshMatch = url.match(/github\.com:([^/]+)\/([^/.]+)/);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }
  return null;
}

// --- GitHub API helpers ---

const API_BASE = 'https://api.github.com';

async function ghFetch(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<Answer> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github.v3+json',
    'Content-Type': 'application/json',
    // GitHub lets a client keep an answer for 60 seconds, and Android's does:
    // the commit the branch is at, or its files, would be those of a minute ago.
    'Cache-Control': 'no-cache',
    ...(options.headers as Record<string, string> ?? {}),
  };
  return fetchInTime(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
}

async function getDefaultBranch(
  owner: string,
  repo: string,
  token: string
): Promise<string> {
  const res = await ghFetch(`/repos/${owner}/${repo}`, token);
  if (!res.ok) throw new Error(`Failed to get repo info: ${res.status}`);
  const data = await res.json();
  return data.default_branch ?? 'main';
}

/** The commit a branch is at, or null when GitHub does not say. */
async function getHead(
  owner: string,
  repo: string,
  branch: string,
  token: string
): Promise<string | null> {
  const res = await ghFetch(`/repos/${owner}/${repo}/git/ref/heads/${encodeRepoPath(branch)}`, token);
  if (!res.ok) return null;
  const sha = (await res.json())?.object?.sha;
  return typeof sha === 'string' && sha !== '' ? sha : null;
}

/** The files of a branch, or of a commit. */
async function getTree(
  owner: string,
  repo: string,
  ref: string,
  token: string
): Promise<GitHubTreeItem[]> {
  const res = await ghFetch(
    `/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`,
    token
  );
  if (!res.ok) throw new Error(`Failed to get tree: ${res.status}`);
  const data = await res.json();
  // GitHub gives at most 100,000 entries and says `truncated` (its REST
  // docs). Part of the list would read as notes deleted on the server.
  if (data.truncated) throw new Error('Failed to get tree: GitHub gave only part of the list of files.');
  return data.tree ?? [];
}

async function getFileContent(
  owner: string,
  repo: string,
  path: string,
  token: string,
  ref?: string
): Promise<GitHubFileContent> {
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const res = await ghFetch(
    `/repos/${owner}/${repo}/contents/${encodeRepoPath(path)}${query}`,
    token
  );
  if (!res.ok) throw new Error(`Failed to get file ${path}: ${res.status}`);
  const file: GitHubFileContent = await res.json();
  if (file.encoding === 'base64') return file;
  // Of a file over 1 MB GitHub sends an empty content here, which would pass
  // for an empty note, and the text only by the file's sha (its REST docs).
  const blob = await ghFetch(`/repos/${owner}/${repo}/git/blobs/${file.sha}`, token);
  if (!blob.ok) throw new Error(`Failed to get file ${path}: ${blob.status}`);
  const { content, encoding } = await blob.json();
  if (encoding !== 'base64') throw new Error(`Failed to get file ${path}: GitHub did not send its content.`);
  return { ...file, content, encoding };
}

async function putFileContent(
  owner: string,
  repo: string,
  path: string,
  content: string,
  token: string,
  branch: string,
  sha?: string,
  message?: string
): Promise<{ sha: string }> {
  const body: Record<string, string> = {
    message: message ?? 'Sync from Noteriv Mobile',
    content: base64Encode(content),
    // Left out, GitHub writes to the default branch, whichever is synced.
    branch,
  };
  if (sha) body.sha = sha;

  const res = await ghFetch(
    `/repos/${owner}/${repo}/contents/${encodeRepoPath(path)}`,
    token,
    { method: 'PUT', body: JSON.stringify(body) }
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to put file ${path}: ${res.status} ${err}`);
  }
  const data = await res.json();
  return { sha: data.content?.sha ?? '' };
}

/** Deletes a file in a commit of its own, naming the text deleted by its `sha`: GitHub refuses when it has another by then. */
async function deleteFileContent(
  owner: string,
  repo: string,
  path: string,
  token: string,
  sha: string,
  branch: string
): Promise<void> {
  const res = await ghFetch(
    `/repos/${owner}/${repo}/contents/${encodeRepoPath(path)}`,
    token,
    { method: 'DELETE', body: JSON.stringify({ message: 'Sync from Noteriv Mobile', sha, branch }) }
  );
  if (!res.ok) throw new Error(`Failed to delete file ${path}: ${res.status} ${await res.text()}`);
}

// --- Commit dates ---

interface HistoryConnection {
  nodes: { authoredDate: string }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

const HISTORY_FILES_PER_QUERY = 20;
const HISTORY_PAGE = 100;
const HISTORY_PAGES = 10;

/** One page of commits for each of some files, or null when the request fails. */
async function historyPage(
  owner: string,
  repo: string,
  ref: string,
  files: { path: string; after: string | null }[],
  token: string
): Promise<Record<string, HistoryConnection | null> | null> {
  const variables: Record<string, string | null> = { owner, name: repo, ref };
  const params = ['$owner: String!', '$name: String!', '$ref: String!'];
  const fields = files.map((file, n) => {
    variables[`p${n}`] = file.path;
    variables[`a${n}`] = file.after;
    params.push(`$p${n}: String!`, `$a${n}: String`);
    return `f${n}: history(first: ${HISTORY_PAGE}, path: $p${n}, after: $a${n}) { nodes { authoredDate } pageInfo { hasNextPage endCursor } }`;
  });
  const query = `query(${params.join(', ')}) { repository(owner: $owner, name: $name) { object(expression: $ref) { ... on Commit { ${fields.join(' ')} } } } }`;
  try {
    const res = await ghFetch('/graphql', token, { method: 'POST', body: JSON.stringify({ query, variables }) });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.data?.repository?.object ?? null;
  } catch {
    return null;
  }
}

/** After this many requests for dates in a row fail, the rest wait for a later sync. */
const HISTORY_FAILURES = 3;

/**
 * What GitHub says about the commits of some files on a branch (see
 * HistoryAnswer in lib/commit-times.ts). The dates come from its GraphQL
 * API, which answers for many files in one request where the REST API takes
 * a request a file. They are author dates, when a change was written, which
 * a rebase keeps. A file's history starts again where it was renamed. A file
 * with more commits than HISTORY_PAGES hold takes its first date from the
 * oldest one read.
 */
async function fileHistories(
  owner: string,
  repo: string,
  ref: string,
  paths: string[],
  token: string
): Promise<Map<string, HistoryAnswer>> {
  const answers = new Map<string, HistoryAnswer>();
  const read = new Map<string, FileHistory>();
  let failures = 0;
  let pending = paths.map((path) => ({ path, after: null as string | null }));
  for (let page = 0; page < HISTORY_PAGES && pending.length > 0; page++) {
    const more: typeof pending = [];
    for (let i = 0; i < pending.length; i += HISTORY_FILES_PER_QUERY) {
      const files = pending.slice(i, i + HISTORY_FILES_PER_QUERY);
      const answer = failures < HISTORY_FAILURES ? await historyPage(owner, repo, ref, files, token) : null;
      failures = answer ? 0 : failures + 1;
      files.forEach((file, n) => {
        const history = answer?.[`f${n}`];
        if (!history) {
          answers.set(file.path, null);
          return;
        }
        // Newest first: the first page has the last change, the last page the first.
        const dates = historyOf(history.nodes.map((node) => node.authoredDate));
        const seen = read.get(file.path);
        const sofar = seen && dates ? { last: seen.last, first: dates.first } : seen ?? dates;
        if (sofar) read.set(file.path, sofar);
        if (history.pageInfo.hasNextPage && history.pageInfo.endCursor) {
          more.push({ path: file.path, after: history.pageInfo.endCursor });
        } else {
          answers.set(file.path, sofar ?? NO_COMMITS);
        }
      });
    }
    pending = more;
  }
  for (const file of pending) answers.set(file.path, read.get(file.path) ?? NO_COMMITS);
  return answers;
}

// --- Helpers ---

function isMarkdownFile(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

function shouldSkipPath(path: string): boolean {
  return path.startsWith('.noteriv/') || path.startsWith('.noteriv\\');
}

/** A repository path for a contents-API URL; `#`, `?` and spaces must not leak into the URL. */
function encodeRepoPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

// --- Pull ---

export async function pull(
  vaultPath: string,
  token: string,
  remote: string,
  branch?: string,
  onProgress?: OnProgress,
  options: SyncOptions = {}
): Promise<SyncResult> {
  const result: SyncResult = { pulled: 0, pushed: 0, errors: [] };
  const parsed = parseRemote(remote);
  if (!parsed) {
    result.errors.push('Invalid GitHub remote URL');
    return result;
  }
  const { owner, repo } = parsed;

  try {
    const branchName = branch ?? (await getDefaultBranch(owner, repo, token));
    const state = await loadSyncState(vaultPath, remote, branch);
    const base = state.files;
    const deleted = await deletionsToSend(vaultPath, state, options);
    // Asked for first: the tree and the notes are then those of this commit. A
    // commit made meanwhile moves the branch on, and the next sync looks again.
    const head = await getHead(owner, repo, branchName, token);
    const at = head ?? branchName;
    const localFiles = await FS.listAllMarkdownFiles(vaultPath);
    const here = notesHere(state, localFiles.map((file) => vaultRelativePath(vaultPath, file.filePath)), (path) => FS.fileExists(vaultFileUri(vaultPath, path)));
    const times = CommitTimes.of(vaultPath, state);
    if (!times?.first && nothingToPull(state, head, new Set([...here, ...(deleted?.paths() ?? [])]))) {
      // Files still waiting for their dates get them all the same.
      const dated = await times?.give(
        (paths) => fileHistories(owner, repo, branchName, paths, token),
        () => saveSyncState(vaultPath, remote, branch, state),
        (done, total) => onProgress?.({ stage: 'dates', done, total })
      );
      if (dated) result.dated = dated;
      return result;
    }
    const tree = await getTree(owner, repo, at, token);

    // Filter to markdown files only, skip .noteriv/
    const remoteFiles = tree.filter(
      (item) =>
        item.type === 'blob' &&
        isMarkdownFile(item.path) &&
        !shouldSkipPath(item.path)
    );

    // Apply deletions made on the remote, but never delete a note that is new
    // or edited on this device: push uploads those.
    const remotePathSet = new Set(remoteFiles.map((f) => f.path));
    for (const file of localFiles) {
      const rel = vaultRelativePath(vaultPath, file.filePath);
      if (shouldSkipPath(rel) || rel.startsWith('.trash/')) continue;
      if (remotePathSet.has(rel)) continue;
      const localContent = await FS.readFile(file.filePath);
      if (shouldDeleteLocal(localContent, base[rel])) {
        FS.deleteFile(file.filePath);
        forget(state, rel);
        result.pulled++;
      }
    }
    // A note gone from both sides has nothing left to sync: kept, it would
    // look deleted on the phone at every sync, and send each to the tree.
    for (const path of Object.keys(base)) if (!remotePathSet.has(path) && !here.has(path)) forget(state, path);

    // Download each file
    const reach = new ServerReach(() => getDefaultBranch(owner, repo, token));
    let done = 0;
    onProgress?.({ stage: 'pull', done, total: remoteFiles.length });
    for (const item of remoteFiles) {
      try {
        let localContent = await readNote(vaultPath, item.path);
        const known = base[item.path];
        let action: PullAction;
        if (localContent !== null && unchangedOnServer(state, item.path, item.sha)) {
          // GitHub has the text of the last sync: the phone's copy decides, with nothing to download.
          action = contentHash(localContent) === known ? 'skip' : 'keep-local';
        } else if (localContent === null && deleted?.has(item.path, known) && unchangedOnServer(state, item.path, item.sha)) {
          // Deleted here, and GitHub has the text of the last sync: push deletes it there.
          action = 'keep-local';
        } else {
          const remoteFile = await getFileContent(owner, repo, item.path, token, at);
          reach.answered();
          const remoteContent = base64Decode(remoteFile.content.replace(/\n/g, ''));
          // Read again: the editor may have saved the note during the download.
          localContent = await readNote(vaultPath, item.path);
          action = pullAction(localContent, remoteContent, known, deleted?.has(item.path, contentHash(remoteContent)));

          switch (action) {
            case 'skip':
              agree(state, item.path, remoteContent, remoteFile.sha);
              break;
            case 'take-remote':
              takeRemote(vaultPath, item.path, localContent, remoteContent);
              agree(state, item.path, remoteContent, remoteFile.sha);
              result.pulled++;
              break;
            case 'keep-local':
              break;
            case 'conflict':
              // Edited on both sides since the last sync: keep this device's
              // version in place and the remote's alongside it. The phone's is
              // then an edit of the remote's like any other, for push to send.
              if (await keepConflictCopy(vaultPath, item.path, remoteContent)) result.pulled++;
              agree(state, item.path, remoteContent, remoteFile.sha);
              break;
          }
        }
        times?.pulled(item.path, action, known !== base[item.path]);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (await reach.failed(err)) {
          result.errors.push(`Pull failed: ${message}`);
          break;
        }
        result.errors.push(`Pull ${item.path}: ${message}`);
      }
      onProgress?.({ stage: 'pull', done: ++done, total: remoteFiles.length });
    }

    // The phone now has all GitHub had at `head`, unless a note could not be taken.
    if (head !== null && result.errors.length === 0) state.head = head;
    else delete state.head;
    // Saved before the server is asked for dates: a sync cut off then still finds the files waiting.
    const save = () => saveSyncState(vaultPath, remote, branch, state);
    save();
    if (reach.lost) {
      result.unreachable = true;
      return result;
    }
    const dated = await times?.give(
      (paths) => fileHistories(owner, repo, branchName, paths, token),
      save,
      (done, total) => onProgress?.({ stage: 'dates', done, total })
    );
    if (dated) result.dated = dated;
  } catch (err) {
    if (err instanceof NoAnswer) result.unreachable = true;
    result.errors.push(
      `Pull failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return result;
}

// --- Push ---

export async function push(
  vaultPath: string,
  token: string,
  remote: string,
  branch?: string,
  onProgress?: OnProgress,
  options: SyncOptions = {}
): Promise<SyncResult> {
  const result: SyncResult = { pulled: 0, pushed: 0, errors: [] };
  const parsed = parseRemote(remote);
  if (!parsed) {
    result.errors.push('Invalid GitHub remote URL');
    return result;
  }
  const { owner, repo } = parsed;

  try {
    const branchName = branch ?? (await getDefaultBranch(owner, repo, token));
    const state = await loadSyncState(vaultPath, remote, branch);
    const base = state.files;
    const deleted = await deletionsToSend(vaultPath, state, options);

    // Only notes new or changed on the phone since they last agreed with
    // GitHub go up. A note still as it was then has nothing to send, even
    // where GitHub has moved on: pull takes that, and sending the old text
    // would undo it.
    const changed: { relPath: string; localContent: string }[] = [];
    for (const file of await FS.listAllMarkdownFiles(vaultPath)) {
      const relPath = vaultRelativePath(vaultPath, file.filePath);
      if (shouldSkipPath(relPath)) continue;
      const localContent = await FS.readFile(file.filePath);
      if (localContent !== null && contentHash(localContent) !== base[relPath]) changed.push({ relPath, localContent });
    }
    const total = changed.length + (deleted?.paths().length ?? 0);
    if (total === 0) return result;

    // Get the remote tree to know current shas
    const tree = await getTree(owner, repo, branchName, token);
    const remoteFileMap = new Map<string, string>(); // path -> sha
    for (const item of tree) {
      if (item.type === 'blob') remoteFileMap.set(item.path, item.sha);
    }

    const reach = new ServerReach(() => getDefaultBranch(owner, repo, token));
    let done = 0;
    let stopped = false;
    const oneDone = () => onProgress?.({ stage: 'push', done: ++done, total });
    onProgress?.({ stage: 'push', done, total });

    for (const { relPath, localContent } of changed) {
      try {
        const remoteSha = remoteFileMap.get(relPath);

        if (remoteSha) {
          // File exists on remote - check if content differs
          try {
            let currentSha = remoteSha;
            // Unless GitHub has the text of the last sync, see what it has: the same text needs no upload.
            if (!unchangedOnServer(state, relPath, remoteSha)) {
              const remoteFile = await getFileContent(
                owner,
                repo,
                relPath,
                token,
                branchName
              );
              const remoteContent = base64Decode(
                remoteFile.content.replace(/\n/g, '')
              );
              if (remoteContent === localContent) {
                agree(state, relPath, localContent, remoteFile.sha);
                continue; // Same content, skip
              }
              // A text the phone has not seen: the pull before this failed, or it was sent since. The next pull takes it.
              if (contentHash(remoteContent) !== base[relPath]) continue;
              currentSha = remoteFile.sha;
            }
            // Update remote file
            const { sha } = await putFileContent(
              owner,
              repo,
              relPath,
              localContent,
              token,
              branchName,
              currentSha,
              'Sync from Noteriv Mobile'
            );
            reach.answered();
            agree(state, relPath, localContent, sha);
            remoteFileMap.set(relPath, sha);
            result.pushed++;
          } catch (err) {
            if (err instanceof NoAnswer) throw err;
            result.errors.push(
              `Push update ${relPath}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        } else {
          // File doesn't exist on remote - create it
          try {
            const { sha } = await putFileContent(
              owner,
              repo,
              relPath,
              localContent,
              token,
              branchName,
              undefined,
              'Sync from Noteriv Mobile'
            );
            reach.answered();
            agree(state, relPath, localContent, sha);
            remoteFileMap.set(relPath, sha);
            result.pushed++;
          } catch (err) {
            if (err instanceof NoAnswer) throw err;
            result.errors.push(
              `Push create ${relPath}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (await reach.failed(err)) {
          result.errors.push(`Push failed: ${message}`);
          stopped = true;
          break;
        }
        result.errors.push(`Push ${relPath}: ${message}`);
      } finally {
        oneDone();
      }
    }
    const save = () => saveSyncState(vaultPath, remote, branch, state);
    // After the uploads: a renamed note goes from its old name once GitHub has the new one.
    if (deleted && !stopped) {
      await sendDeletions(deleted, state, remoteFileMap, {
        bySha: true,
        read: async (path) => {
          const { content, sha } = await getFileContent(owner, repo, path, token, branchName);
          return { content: base64Decode(content.replace(/\n/g, '')), version: sha };
        },
        remove: (path, sha) => deleteFileContent(owner, repo, path, token, sha, branchName),
      }, save, reach, result, oneDone);
    }

    save();
    if (reach.lost) result.unreachable = true;
  } catch (err) {
    if (err instanceof NoAnswer) result.unreachable = true;
    result.errors.push(
      `Push failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return result;
}

// --- Fresh Clone (the notes as GitHub has them, whatever the phone has) ---

/** A larger file that is not a note is left out of a clone: the phone would hold it in memory three times over. */
const LARGEST_FILE = 25 * 1024 * 1024;

export async function freshClone(
  vaultPath: string,
  token: string,
  remote: string,
  branch?: string,
  onProgress?: OnProgress
): Promise<SyncResult> {
  const result: SyncResult = { pulled: 0, pushed: 0, errors: [] };
  const parsed = parseRemote(remote);
  if (!parsed) {
    result.errors.push('Invalid GitHub remote URL');
    return result;
  }
  const { owner, repo } = parsed;

  try {
    const branchName = branch ?? (await getDefaultBranch(owner, repo, token));
    const tree = await getTree(owner, repo, branchName, token);

    // Sync sends only notes to GitHub, so a picture or any other file in the
    // vault may be the only copy there is. One the phone has stays as it is;
    // one it lacks is downloaded.
    const remoteFiles = tree.filter(
      (item) =>
        item.type === 'blob' &&
        !shouldSkipPath(item.path) &&
        (isMarkdownFile(item.path) || !FS.fileExists(vaultFileUri(vaultPath, item.path)))
    );
    // What the last sync knew of a note counts until the note is downloaded:
    // a clone that is cut off then leaves a vault that syncs as before.
    const last = await loadSyncState(vaultPath, remote, branch);
    const state: SyncState = { files: last.files, shas: last.shas };
    // What was deleted here comes back with the rest.
    await clearDeletedNotes(vaultPath);
    const times = CommitTimes.of(vaultPath, state);
    const reach = new ServerReach(() => getDefaultBranch(owner, repo, token));
    let done = 0;
    let allNotes = true;
    onProgress?.({ stage: 'pull', done, total: remoteFiles.length });

    for (const item of remoteFiles) {
      try {
        if (!isMarkdownFile(item.path) && (item.size ?? 0) > LARGEST_FILE) throw new Error('The file is too large to download here.');
        const remoteFile = await getFileContent(owner, repo, item.path, token, branchName);
        reach.answered();
        const encoded = remoteFile.content.replace(/\n/g, '');
        if (isMarkdownFile(item.path)) {
          const remoteContent = base64Decode(encoded);
          const localContent = await readNote(vaultPath, item.path);
          if (localContent !== remoteContent) takeRemote(vaultPath, item.path, localContent, remoteContent);
          agree(state, item.path, remoteContent, remoteFile.sha);
        } else {
          FS.writeBytes(vaultFileUri(vaultPath, item.path), Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
        }
        times?.wrote(item.path);
        result.pulled++;
      } catch (err) {
        if (isMarkdownFile(item.path)) allNotes = false;
        const message = err instanceof Error ? err.message : String(err);
        if (await reach.failed(err)) {
          allNotes = false;
          result.errors.push(`Fresh clone failed: ${message}`);
          break;
        }
        result.errors.push(`Clone ${item.path}: ${message}`);
      }
      onProgress?.({ stage: 'pull', done: ++done, total: remoteFiles.length });
    }
    // Every note GitHub has is here now, and those it does not have go to the
    // trash. When one could not be taken they stay where they are.
    if (allNotes) {
      // One name can be written in two ways ("é", or "e" and an accent), and iOS takes them for one.
      const onGitHub = new Set(tree.map((item) => item.path.normalize('NFC')));
      for (const file of await FS.listAllMarkdownFiles(vaultPath)) {
        const path = vaultRelativePath(vaultPath, file.filePath);
        if (!onGitHub.has(path.normalize('NFC')) && !FS.trashFile(file.filePath, vaultPath)) {
          result.errors.push(`Clone ${path}: It is not on GitHub and could not be moved to the trash.`);
        }
      }
      for (const path of Object.keys(state.files)) if (!onGitHub.has(path.normalize('NFC'))) forget(state, path);
    }
    const save = () => saveSyncState(vaultPath, remote, branch, state);
    save();
    if (reach.lost) {
      result.unreachable = true;
      return result;
    }
    await times?.give(
      (paths) => fileHistories(owner, repo, branchName, paths, token),
      save,
      (done, total) => onProgress?.({ stage: 'dates', done, total })
    );
  } catch (err) {
    if (err instanceof NoAnswer) result.unreachable = true;
    result.errors.push(
      `Fresh clone failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return result;
}

// --- Full Sync ---

export async function sync(
  vaultPath: string,
  token: string,
  remote: string,
  branch?: string,
  onProgress?: OnProgress,
  options: SyncOptions = {}
): Promise<SyncResult> {
  const pullResult = await pull(vaultPath, token, remote, branch, onProgress, options);
  // A server that could not be reached would not take the changes either.
  if (pullResult.unreachable) return pullResult;
  const pushResult = await push(vaultPath, token, remote, branch, onProgress, options);

  return {
    pulled: pullResult.pulled,
    pushed: pushResult.pushed,
    errors: [...pullResult.errors, ...pushResult.errors],
    ...(pullResult.dated ? { dated: pullResult.dated } : {}),
    ...(pushResult.unreachable ? { unreachable: true } : {}),
  };
}
