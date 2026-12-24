import { CommitTimes, historyOf, NO_COMMITS, type FileHistory, type HistoryAnswer } from '@/lib/commit-times';
import * as FS from '@/lib/file-system';
import { fetchInTime, NoAnswer, ServerReach } from '@/lib/in-time';
import type { OnProgress } from '@/lib/sync-progress';
import {
  agree,
  conflictCopyPath,
  contentHash,
  deletedHere,
  forget,
  loadSyncState,
  notesHere,
  nothingToPull,
  pullAction,
  saveSyncState,
  type PullAction,
  type SyncOptions,
  type SyncState,
  shouldDeleteLocal,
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

// Cache of remote file shas keyed by "owner/repo:path"
const shaCache = new Map<string, string>();

function shaCacheKey(owner: string, repo: string, path: string): string {
  return `${owner}/${repo}:${path}`;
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
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github.v3+json',
    'Content-Type': 'application/json',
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

async function getTree(
  owner: string,
  repo: string,
  branch: string,
  token: string
): Promise<GitHubTreeItem[]> {
  const res = await ghFetch(
    `/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`,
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
  return res.json();
}

async function putFileContent(
  owner: string,
  repo: string,
  path: string,
  content: string,
  token: string,
  sha?: string,
  message?: string
): Promise<{ sha: string }> {
  const body: Record<string, string> = {
    message: message ?? 'Sync from Noteriv Mobile',
    content: base64Encode(content),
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

/** Deletes a file in a commit of its own, naming the text deleted by its `sha`. */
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
  const sendDeletions = options.sendDeletions === true;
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
    // Asked for before the tree: a commit made while it is read moves the
    // branch on from it, and the next sync looks again.
    const head = await getHead(owner, repo, branchName, token);
    const localFiles = await FS.listAllMarkdownFiles(vaultPath);
    const here = notesHere(state, localFiles.map((file) => vaultRelativePath(vaultPath, file.filePath)), (path) => FS.fileExists(vaultFileUri(vaultPath, path)));
    const times = CommitTimes.of(vaultPath, state);
    if (!times?.first && nothingToPull(state, head, here, sendDeletions)) {
      // Files still waiting for their dates get them all the same.
      const dated = await times?.give(
        (paths) => fileHistories(owner, repo, branchName, paths, token),
        () => saveSyncState(vaultPath, remote, branch, state),
        (done, total) => onProgress?.({ stage: 'dates', done, total })
      );
      if (dated) result.dated = dated;
      return result;
    }
    const tree = await getTree(owner, repo, branchName, token);

    // Filter to markdown files only, skip .noteriv/
    const remoteFiles = tree.filter(
      (item) =>
        item.type === 'blob' &&
        isMarkdownFile(item.path) &&
        !shouldSkipPath(item.path)
    );

    // Update sha cache
    for (const item of remoteFiles) {
      shaCache.set(shaCacheKey(owner, repo, item.path), item.sha);
    }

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
    const reach = new ServerReach();
    let done = 0;
    onProgress?.({ stage: 'pull', done, total: remoteFiles.length });
    for (const item of remoteFiles) {
      try {
        const localPath = vaultFileUri(vaultPath, item.path);
        const localContent = await FS.readFile(localPath);
        const known = base[item.path];
        let action: PullAction;
        if (localContent !== null && unchangedOnServer(state, item.path, item.sha)) {
          // GitHub has the text of the last sync: the phone's copy decides, with nothing to download.
          action = contentHash(localContent) === known ? 'skip' : 'keep-local';
        } else if (localContent === null && sendDeletions && unchangedOnServer(state, item.path, item.sha)) {
          // Deleted here, and GitHub has the text of the last sync: push deletes it there.
          action = 'keep-local';
        } else {
          const remoteFile = await getFileContent(owner, repo, item.path, token, branchName);
          const remoteContent = base64Decode(remoteFile.content.replace(/\n/g, ''));
          action = pullAction(localContent, remoteContent, known, sendDeletions);

          switch (action) {
            case 'skip':
              agree(state, item.path, remoteContent, remoteFile.sha);
              break;
            case 'take-remote':
              FS.writeFile(localPath, remoteContent);
              agree(state, item.path, remoteContent, remoteFile.sha);
              result.pulled++;
              break;
            case 'keep-local':
              break;
            case 'conflict': {
              // Edited on both sides since the last sync: keep this device's
              // version in place and the remote's alongside it.
              const copy = vaultFileUri(vaultPath, conflictCopyPath(item.path));
              if ((await FS.readFile(copy)) === null) {
                FS.writeFile(copy, remoteContent);
                result.pulled++;
              }
              break;
            }
          }
        }
        times?.pulled(item.path, action, known !== base[item.path]);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (reach.failed(err)) {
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

    // Only notes new or changed on the phone since they last agreed with
    // GitHub go up. A note still as it was then has nothing to send, even
    // where GitHub has moved on: pull takes that, and sending the old text
    // would undo it. With deletions sent, a note deleted here goes up as a
    // deletion (null).
    const changed: { relPath: string; localContent: string | null }[] = [];
    const localFiles = await FS.listAllMarkdownFiles(vaultPath);
    for (const file of localFiles) {
      const relPath = vaultRelativePath(vaultPath, file.filePath);
      if (shouldSkipPath(relPath)) continue;
      const localContent = await FS.readFile(file.filePath);
      if (localContent !== null && contentHash(localContent) !== base[relPath]) changed.push({ relPath, localContent });
    }
    if (options.sendDeletions) {
      const here = notesHere(state, localFiles.map((file) => vaultRelativePath(vaultPath, file.filePath)), (path) => FS.fileExists(vaultFileUri(vaultPath, path)));
      for (const relPath of deletedHere(state, here)) changed.push({ relPath, localContent: null });
    }
    if (changed.length === 0) return result;

    // Get the remote tree to know current shas
    const tree = await getTree(owner, repo, branchName, token);
    const remoteFileMap = new Map<string, string>(); // path -> sha
    for (const item of tree) {
      if (item.type === 'blob') {
        remoteFileMap.set(item.path, item.sha);
        shaCache.set(shaCacheKey(owner, repo, item.path), item.sha);
      }
    }

    const reach = new ServerReach();
    let done = 0;
    onProgress?.({ stage: 'push', done, total: changed.length });

    for (const { relPath, localContent } of changed) {
      try {
        if (localContent === null) {
          // Deleted here. Changed on GitHub since, it stays there, and pull brings it back.
          const listed = remoteFileMap.get(relPath);
          if (!listed) forget(state, relPath);
          else if (
            unchangedOnServer(state, relPath, listed) ||
            contentHash(base64Decode((await getFileContent(owner, repo, relPath, token, branchName)).content.replace(/\n/g, ''))) === base[relPath]
          ) {
            await deleteFileContent(owner, repo, relPath, token, listed, branchName);
            shaCache.delete(shaCacheKey(owner, repo, relPath));
            forget(state, relPath);
            result.pushed++;
          }
          continue;
        }
        const remoteSha = remoteFileMap.get(relPath) ??
          shaCache.get(shaCacheKey(owner, repo, relPath));

        if (remoteSha) {
          // File exists on remote - check if content differs
          try {
            let currentSha = remoteSha;
            // Unless GitHub has the text of the last sync, see what it has: the same text needs no upload.
            if (!unchangedOnServer(state, relPath, remoteFileMap.get(relPath))) {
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
              currentSha = remoteFile.sha;
            }
            // Update remote file
            const { sha } = await putFileContent(
              owner,
              repo,
              relPath,
              localContent,
              token,
              currentSha,
              'Sync from Noteriv Mobile'
            );
            shaCache.set(shaCacheKey(owner, repo, relPath), sha);
            agree(state, relPath, localContent, sha);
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
              undefined,
              'Sync from Noteriv Mobile'
            );
            shaCache.set(shaCacheKey(owner, repo, relPath), sha);
            agree(state, relPath, localContent, sha);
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
        if (reach.failed(err)) {
          result.errors.push(`Push failed: ${message}`);
          break;
        }
        result.errors.push(`Push ${relPath}: ${message}`);
      } finally {
        onProgress?.({ stage: 'push', done: ++done, total: changed.length });
      }
    }

    saveSyncState(vaultPath, remote, branch, state);
    if (reach.lost) result.unreachable = true;
  } catch (err) {
    if (err instanceof NoAnswer) result.unreachable = true;
    result.errors.push(
      `Push failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return result;
}

// --- Fresh Clone (delete all + pull) ---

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

    // Nuke all vault contents except .noteriv/ and .trash/
    const base = vaultPath.endsWith('/') ? vaultPath.slice(0, -1) : vaultPath;
    console.log('[FreshClone] Vault path:', base);
    const entries = FS.readDir(base);
    console.log('[FreshClone] Found', entries.length, 'entries to process');
    for (const entry of entries) {
      const name = entry.name;
      if (name === '.noteriv' || name === '.trash') {
        console.log('[FreshClone] Skipping:', name);
        continue;
      }
      console.log('[FreshClone] Deleting:', entry.path, entry.isDirectory ? '(dir)' : '(file)');
      if (entry.isDirectory) {
        const ok = FS.deleteDir(entry.path);
        console.log('[FreshClone] deleteDir result:', ok);
      } else {
        const ok = FS.deleteFile(entry.path);
        console.log('[FreshClone] deleteFile result:', ok);
      }
    }
    // Verify deletion
    const remaining = FS.readDir(base);
    console.log('[FreshClone] After delete:', remaining.length, 'entries remain:', remaining.map(e => e.name));

    // Pull all remote files (not just markdown — clone everything)
    const remoteFiles = tree.filter(
      (item) =>
        item.type === 'blob' &&
        !shouldSkipPath(item.path)
    );
    console.log('[FreshClone] Remote files to download:', remoteFiles.length);
    const state: SyncState = { files: {} };
    const times = CommitTimes.of(vaultPath, state);
    const reach = new ServerReach();
    let done = 0;
    onProgress?.({ stage: 'pull', done, total: remoteFiles.length });

    for (const item of remoteFiles) {
      try {
        const localPath = vaultFileUri(vaultPath, item.path);
        console.log('[FreshClone] Downloading:', item.path, '->', localPath);
        const remoteFile = await getFileContent(owner, repo, item.path, token, branchName);
        const remoteContent = base64Decode(remoteFile.content.replace(/\n/g, ''));
        const ok = FS.writeFile(localPath, remoteContent);
        console.log('[FreshClone] Write result:', ok);
        shaCache.set(shaCacheKey(owner, repo, item.path), item.sha);
        if (ok) times?.wrote(item.path);
        if (ok && isMarkdownFile(item.path)) agree(state, item.path, remoteContent, remoteFile.sha);
        result.pulled++;
      } catch (err) {
        console.log('[FreshClone] Error downloading:', item.path, err);
        const message = err instanceof Error ? err.message : String(err);
        if (reach.failed(err)) {
          result.errors.push(`Fresh clone failed: ${message}`);
          break;
        }
        result.errors.push(`Clone ${item.path}: ${message}`);
      }
      onProgress?.({ stage: 'pull', done: ++done, total: remoteFiles.length });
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
    console.log('[FreshClone] Done. Pulled:', result.pulled, 'Errors:', result.errors.length);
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
