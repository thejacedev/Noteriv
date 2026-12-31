import { GitProvider } from '@/types';
import { CommitTimes, historyOf, NO_COMMITS, type FileHistory, type HistoryAnswer } from '@/lib/commit-times';
import { deletionsToSend, sendDeletions } from '@/lib/deleted-notes';
import * as FS from '@/lib/file-system';
import * as GitHub from '@/lib/github-sync';
import { fetchInTime, NoAnswer, ServerReach, TooManyRequests, type Answer } from '@/lib/in-time';
import { getItem, KEYS } from '@/lib/storage';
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
  shouldDeleteLocal,
  takeRemote,
  unchangedOnServer,
  vaultFileUri,
  vaultRelativePath,
  type PullAction,
  type SyncOptions,
} from '@/lib/sync-state';

export type SyncProvider = GitProvider;
export type SyncResult = GitHub.SyncResult;

interface Remote {
  provider: SyncProvider;
  baseUrl: string;
  project: string;
}

interface RemoteFile {
  path: string;
  sha?: string;
}

function originFromRemote(remote: string): { origin: string; project: string } | null {
  const trimmed = remote.trim().replace(/\.git\/?$/, '');
  const ssh = trimmed.match(/^(?:ssh:\/\/)?git@([^/:]+)(?::(\d+))?[:/]([^\s]+)$/);
  if (ssh) return { origin: `https://${ssh[1]}${ssh[2] ? `:${ssh[2]}` : ''}`, project: ssh[3] };
  try {
    const url = new URL(trimmed);
    return { origin: url.origin, project: url.pathname.replace(/^\/+|\/+$/g, '') };
  } catch {
    return null;
  }
}

export function detectProvider(remote: string, hint?: SyncProvider): SyncProvider | null {
  if (hint) return hint;
  const host = originFromRemote(remote)?.origin.toLowerCase() ?? '';
  if (host.includes('github.com')) return 'github';
  if (host.includes('gitlab')) return 'gitlab';
  if (host.includes('gitea') || host.includes('forgejo')) return 'gitea';
  return null;
}

function parseRemote(remoteUrl: string, hint?: SyncProvider): Remote | null {
  const parsed = originFromRemote(remoteUrl);
  const provider = detectProvider(remoteUrl, hint);
  if (!parsed || !provider || !parsed.project) return null;
  return { provider, baseUrl: parsed.origin, project: parsed.project };
}

export async function getVaultToken(vaultId: string): Promise<string | null> {
  // Old installs keep working without migrating their GitHub token.
  return (await getItem<string>(KEYS.GIT_TOKEN(vaultId))) ?? await getItem<string>(KEYS.GITHUB_TOKEN(vaultId));
}

function encodeBase64(value: string): string {
  const utf8 = encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  if (typeof btoa === 'function') return btoa(utf8);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes = new TextEncoder().encode(value);
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const first = bytes[i];
    const second = bytes[i + 1] ?? 0;
    const third = bytes[i + 2] ?? 0;
    result += chars[first >> 2];
    result += chars[((first & 3) << 4) | (second >> 4)];
    result += i + 1 < bytes.length ? chars[((second & 15) << 2) | (third >> 6)] : '=';
    result += i + 2 < bytes.length ? chars[third & 63] : '=';
  }
  return result;
}

function decodeBase64(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9+/]/g, '');
  if (typeof atob === 'function') {
    const latin1 = atob(cleaned);
    return decodeURIComponent(latin1.split('').map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''));
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    const first = chars.indexOf(cleaned[i]);
    const second = chars.indexOf(cleaned[i + 1]);
    const third = chars.indexOf(cleaned[i + 2]);
    const fourth = chars.indexOf(cleaned[i + 3]);
    bytes.push((first << 2) | (second >> 4));
    if (third !== -1) bytes.push(((second & 15) << 4) | (third >> 2));
    if (fourth !== -1) bytes.push(((third & 3) << 6) | fourth);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function api(remote: Remote, path: string, token: string, options: RequestInit = {}): Promise<Answer> {
  const headers = {
    ...(remote.provider === 'gitlab' ? { 'PRIVATE-TOKEN': token } : { Authorization: `token ${token}` }),
    'Content-Type': 'application/json',
    // An answer kept by the phone, or by a proxy in front of the server, would be from before the last change.
    'Cache-Control': 'no-cache',
    ...(options.headers as Record<string, string>),
  };
  const prefix = remote.provider === 'gitlab' ? '/api/v4' : '/api/v1';
  return fetchInTime(`${remote.baseUrl}${prefix}${path}`, { ...options, headers });
}

/** The server's own words for a refusal, when its answer has any. */
function serverMessage(body: string): string {
  try {
    const parsed = JSON.parse(body);
    const text = parsed.message ?? parsed.error_description ?? parsed.error;
    if (typeof text === 'string') return text;
  } catch {}
  return body.trim().slice(0, 200);
}

/** What a refused request most likely means, in words the person holding the phone can act on. */
export function explainStatus(provider: SyncProvider, status: number, body = ''): string {
  if (status === 401) return 'the server rejected the token (401). It may be mistyped, expired or revoked.';
  if (status === 404) return 'repository not found (404). Check the address, and that the token can see this repository.';
  // GitLab names a scope problem; every other 403 is about what the account may do.
  if (status === 403 && provider === 'gitlab' && body.includes('insufficient_scope')) {
    return 'the token is not allowed to do this (403). A GitLab token needs the "api" scope; read_repository and write_repository are not enough for the phone app.';
  }
  // GitLab's words for a token whose role may not write to the branch.
  if (status === 403 && provider === 'gitlab' && body.includes('not allowed to push into this branch')) {
    return 'the token may not write to this branch (403). Its role is too low, or the branch is protected: give the token the Maintainer role, or allow its role to push under Settings > Repository > Protected branches on GitLab.';
  }
  const said = serverMessage(body);
  if (status === 403) {
    const role = provider === 'gitlab' ? ' On GitLab, check the role of the token: Guest cannot read a private repository, and writing needs Developer or Maintainer.' : '';
    return `the server refused this (403${said ? `: ${said}` : ''}). The token or its account may not be allowed to read or change this repository.${role}`;
  }
  return `the server answered ${status}${said ? `: ${said}` : ''}.`;
}

async function refusal(remote: Remote, response: Answer): Promise<string> {
  return explainStatus(remote.provider, response.status, await response.text().catch(() => ''));
}

function repositoryPath(remote: Remote): string {
  return remote.provider === 'gitlab' ? `/projects/${encodeURIComponent(remote.project)}` : `/repos/${remote.project}`;
}

/** The parts of a repository's own description that the app reads (GitLab's project, Gitea's repository). */
interface RepositoryInfo {
  default_branch?: string | null;
  permissions?: {
    project_access?: { access_level?: number } | null;
    group_access?: { access_level?: number } | null;
  } | null;
}

/** What the server says about the repository itself: its default branch, and what this token may do with it. */
async function describeRepository(remote: Remote, token: string): Promise<RepositoryInfo> {
  const response = await api(remote, repositoryPath(remote), token);
  if (!response.ok) throw new Error(`Could not read the repository: ${await refusal(remote, response)}`);
  return response.json();
}

async function branch(remote: Remote, token: string): Promise<string> {
  return (await describeRepository(remote, token)).default_branch ?? 'main';
}

const GITLAB_ROLES: Record<number, string> = { 5: 'Minimal Access', 10: 'Guest', 15: 'Planner', 20: 'Reporter', 30: 'Developer', 40: 'Maintainer', 50: 'Owner' };

/** The role a GitLab token has in a project: its own or the one its group gives it, whichever is higher. */
function gitlabRole(info: RepositoryInfo): number | null {
  const levels = [info.permissions?.project_access?.access_level, info.permissions?.group_access?.access_level]
    .filter((level): level is number => typeof level === 'number');
  return levels.length > 0 ? Math.max(...levels) : null;
}

/**
 * What stops a GitLab token from syncing this repository, or null when
 * nothing does. The "api" scope is not all a token needs. A project or group
 * access token also has a role, picked when it is created. Guest cannot read
 * a private repository at all, Reporter reads and cannot write, and Developer
 * cannot write to a protected branch, which the default branch is unless
 * someone changed that. Every one of them can read the project's
 * description, so before this check they all "connected" and then failed on
 * every sync (issue 51).
 *
 * GitLab answers the question itself: a branch says whether this token may
 * push to it. A repository with no commits has no branch to ask, so there
 * only a role that can never write is turned away.
 */
async function gitlabAccessProblem(remote: Remote, token: string, info: RepositoryInfo, ref: string): Promise<string | null> {
  const level = gitlabRole(info);
  const role = level === null ? null : GITLAB_ROLES[level] ?? null;
  const needs = 'Syncing needs the Maintainer role (Developer is enough when the branch is not protected). For a project or group access token the role is chosen when the token is created.';
  const response = await api(remote, `${repositoryPath(remote)}/repository/branches/${encodeURIComponent(ref)}`, token);
  if (response.status === 403) {
    return `This token may not read the files in this repository.${role ? ` It has the ${role} role.` : ''} ${needs}`;
  }
  const readOnly = `This token may read this repository but not write to ${response.ok ? `its branch "${ref}"` : 'it'}, so notes from the phone could not be saved there.`;
  if (response.ok) {
    const found = await response.json();
    if (found.can_push !== false) return null;
    if (level !== null && level >= 30 && found.protected) {
      return `${readOnly} The branch is protected and the token has the ${role} role: use a token with the Maintainer role, or allow ${role}s to push under Settings > Repository > Protected branches on GitLab.`;
    }
    return `${readOnly}${role ? ` It has the ${role} role.` : ''} ${needs}`;
  }
  if (level !== null && level < 30) return `${readOnly} It has the ${role ?? 'a low'} role. ${needs}`;
  return null;
}

/**
 * A tree request fails the same way for a repository that has no commits yet,
 * for a branch that is not there, and for a repository that is gone (GitLab:
 * 404 for all three; Gitea: "sha not found"). Only the first may be read as
 * "no files", so ask the repository itself which one it is.
 */
async function missingTree(remote: Remote, token: string, ref: string): Promise<null> {
  const response = await api(remote, repositoryPath(remote), token);
  if (!response.ok) throw new Error(`Failed to get repository tree: ${await refusal(remote, response)}`);
  const info = await response.json();
  if (remote.provider === 'gitlab' ? info.empty_repo === true : info.empty === true) return null;
  throw new Error(`Failed to get repository tree: the repository has no branch "${ref}". Disconnect it and connect it again in Settings, so the app picks up its default branch.`);
}

/**
 * The commit a branch is at, or null when the server does not say: a
 * repository with no commits or a branch that is not there, which listFiles
 * tells apart.
 */
async function headOf(remote: Remote, token: string, ref: string): Promise<string | null> {
  const repository = remote.provider === 'gitlab' ? `${repositoryPath(remote)}/repository` : repositoryPath(remote);
  const response = await api(remote, `${repository}/branches/${encodeURIComponent(ref)}`, token);
  if (!response.ok) return null;
  const id = (await response.json())?.commit?.id;
  return typeof id === 'string' && id !== '' ? id : null;
}

/** Pages of a Gitea tree read at most: 100,000 entries. */
const TREE_PAGES = 100;

/**
 * The files of a branch, or null when the repository has no commits yet.
 * With `commit` they are the files at that commit of it: GitLab gives them a
 * page at a time, and a commit made meanwhile would move files from one page
 * to another, where a note missed looks deleted.
 */
async function listFiles(remote: Remote, token: string, ref: string, commit?: string | null): Promise<RemoteFile[] | null> {
  if (remote.provider === 'gitlab') {
    const files: RemoteFile[] = [];
    for (let page = 1; ; page++) {
      const response = await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/tree?ref=${encodeURIComponent(commit ?? ref)}&recursive=true&per_page=100&page=${page}`, token);
      if (response.status === 404 && page === 1) return missingTree(remote, token, ref);
      if (!response.ok) throw new Error(`Failed to get repository tree: ${await refusal(remote, response)}`);
      const items = await response.json();
      files.push(...items.filter((item: { type: string }) => item.type === 'blob').map((item: { path: string; id: string }) => ({ path: item.path, sha: item.id })));
      if (items.length < 100) break;
    }
    return files;
  }
  // Gitea and Forgejo give the tree 1000 entries at a time, folders counted,
  // and say `truncated` while there are more (seen on Gitea 1.27.3 and 28.5
  // and on Codeberg, Forgejo 17, on 2026-12-23). The app once read only the
  // first 1000, and the notes after them never reached the phone. The later
  // pages are asked for by the commit the first one came from, so a commit
  // made meanwhile cannot shift entries between pages.
  const files: RemoteFile[] = [];
  let at = commit ?? ref;
  for (let page = 1; page <= TREE_PAGES; page++) {
    const response = await api(remote, `/repos/${remote.project}/git/trees/${encodeURIComponent(at)}?recursive=1&page=${page}`, token);
    if (page === 1 && (response.status === 404 || response.status === 400)) return missingTree(remote, token, ref);
    if (!response.ok) throw new Error(`Failed to get repository tree: ${await refusal(remote, response)}`);
    const data: { sha?: string; page?: number; truncated?: boolean; tree?: { path: string; type: string; sha: string }[] | null } = await response.json();
    const items = data.tree ?? [];
    files.push(...items.filter((item) => item.type === 'blob').map((item) => ({ path: item.path, sha: item.sha })));
    if (!data.truncated) return files;
    // A server that gives no more, or the same page again, would never get to the end.
    if (items.length === 0 || !data.sha || (data.page !== undefined && data.page !== page)) break;
    at = data.sha;
  }
  // Part of the list would read as notes deleted on the server.
  throw new Error('Failed to get repository tree: the server gave only part of the list of files.');
}

/** GitLab's files API takes the path as one encoded segment; Gitea's contents API takes it as segments. */
function encodeFilePath(remote: Remote, path: string): string {
  return remote.provider === 'gitlab' ? encodeURIComponent(path) : path.split('/').map(encodeURIComponent).join('/');
}

/** A file's text, and the sha of the blob it came from when the server says. GitLab also names the last commit that changed the file. */
async function readRemoteFile(remote: Remote, token: string, ref: string, path: string): Promise<{ content: string; sha?: string; commit?: string }> {
  const encodedPath = encodeFilePath(remote, path);
  if (remote.provider === 'gitlab') {
    const response = await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/files/${encodedPath}/raw?ref=${encodeURIComponent(ref)}`, token);
    if (!response.ok) throw new Error(`Failed to get file ${path}: ${response.status}`);
    // GitLab names the blob in a header (seen on gitlab.com on 2026-12-23).
    return {
      content: await response.text(),
      sha: response.headers.get('X-Gitlab-Blob-Id') ?? undefined,
      commit: response.headers.get('X-Gitlab-Last-Commit-Id') ?? undefined,
    };
  }
  const response = await api(remote, `/repos/${remote.project}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`, token);
  if (!response.ok) throw new Error(`Failed to get file ${path}: ${response.status}`);
  const data = await response.json();
  return { content: decodeBase64(data.content), sha: data.sha };
}

/** Writes a file, and gives the sha of the blob it now has when the server says (GitLab does not). */
async function writeRemoteFile(remote: Remote, token: string, ref: string, path: string, content: string, sha?: string): Promise<string | undefined> {
  const encodedPath = encodeFilePath(remote, path);
  const message = 'Sync from Noteriv Mobile';
  if (remote.provider === 'gitlab') {
    const response = await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/files/${encodedPath}`, token, {
      method: sha ? 'PUT' : 'POST',
      body: JSON.stringify({ branch: ref, content, commit_message: message, encoding: 'text' }),
    });
    if (!response.ok) throw new Error(`Failed to write file ${path}: ${await refusal(remote, response)}`);
    return undefined;
  }
  // Gitea/Forgejo create with POST and update with PUT (which requires the sha).
  const response = await api(remote, `/repos/${remote.project}/contents/${encodedPath}`, token, {
    method: sha ? 'PUT' : 'POST',
    body: JSON.stringify({ branch: ref, content: encodeBase64(content), message, ...(sha ? { sha } : {}) }),
  });
  if (!response.ok) throw new Error(`Failed to write file ${path}: ${await refusal(remote, response)}`);
  const written: { content?: { sha?: unknown } } | null = await response.json().catch(() => null);
  return typeof written?.content?.sha === 'string' ? written.content.sha : undefined;
}

/**
 * Deletes a file in a commit of its own, if it still is `version`: for Gitea
 * and Forgejo the sha of its text, for GitLab the last commit that changed
 * it. Each refuses when the file was changed since.
 */
async function deleteRemoteFile(remote: Remote, token: string, ref: string, path: string, version: string): Promise<void> {
  const message = 'Sync from Noteriv Mobile';
  const response = remote.provider === 'gitlab'
    ? await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/files/${encodeFilePath(remote, path)}`, token, {
      method: 'DELETE',
      body: JSON.stringify({ branch: ref, commit_message: message, last_commit_id: version }),
    })
    : await api(remote, `/repos/${remote.project}/contents/${encodeFilePath(remote, path)}`, token, {
      method: 'DELETE',
      body: JSON.stringify({ branch: ref, message, sha: version }),
    });
  if (!response.ok) throw new Error(`Failed to delete file ${path}: ${await refusal(remote, response)}`);
}

/**
 * What Gitea or Forgejo says about the commits of a file (see HistoryAnswer
 * in lib/commit-times.ts). Asked about one file, the commits API gives pages
 * of its own size (the server's CommitsRangeSize, 50 unless changed)
 * whatever `limit` says, newest first, and X-Total-Count counts all of the
 * file's commits. So the oldest commit is the last one on the page that
 * count ends on, and two requests give any file's dates. A path with no
 * commits is 404. Seen on gitea.com (Gitea 29.0) and Codeberg (Forgejo 17)
 * on 2026-12-22. A file's history starts again where it was renamed.
 */
async function giteaFileHistory(remote: Remote, token: string, ref: string, path: string): Promise<HistoryAnswer> {
  const page = async (n: number) => {
    const query = `sha=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&limit=50&page=${n}&stat=false&verification=false&files=false`;
    const response = await api(remote, `/repos/${remote.project}/commits?${query}`, token);
    if (!response.ok) return { status: response.status, total: 0, dates: [] };
    const commits: { commit?: { author?: { date?: string } } }[] = await response.json();
    return { status: response.status, total: Number(response.headers.get('X-Total-Count')), dates: commits.map((item) => item.commit?.author?.date) };
  };
  try {
    const newest = await page(1);
    if (newest.status === 404) return NO_COMMITS;
    if (newest.status !== 200) return null;
    if (newest.dates.length === 0) return NO_COMMITS;
    // All of them are on this page (or the server does not count them): its last is the oldest.
    if (!(newest.total > newest.dates.length)) return historyOf(newest.dates) ?? NO_COMMITS;
    const oldest = await page(Math.ceil(newest.total / newest.dates.length));
    if (oldest.status !== 200 || oldest.dates.length === 0) return null;
    return historyOf([...newest.dates, ...oldest.dates]) ?? NO_COMMITS;
  } catch {
    return null;
  }
}

/** Pages of a file's commits read from GitLab at most; a file with more takes its first date from the oldest one read. */
const GITLAB_HISTORY_PAGES = 10;

/**
 * What GitLab says about the commits of a file (see HistoryAnswer in
 * lib/commit-times.ts). GitLab does not say how many commits a file has, so
 * its history is read a page of 100 at a time, newest first, until
 * X-Next-Page comes back empty (seen on gitlab.com on 2026-12-23). Most
 * notes have fewer than 100 commits and take one request. A path with no
 * commits gives an empty page. A file's history starts again where it was
 * renamed.
 */
async function gitlabFileHistory(remote: Remote, token: string, ref: string, path: string): Promise<HistoryAnswer> {
  let sofar: FileHistory | null = null;
  try {
    for (let page = 1; page <= GITLAB_HISTORY_PAGES; page++) {
      const query = `ref_name=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&per_page=100&page=${page}`;
      const response = await api(remote, `${repositoryPath(remote)}/repository/commits?${query}`, token);
      if (!response.ok) return null;
      const commits: { authored_date?: string }[] = await response.json();
      const dates = historyOf(commits.map((item) => item.authored_date));
      // Newest first: the first page has the last change, the last page the first.
      sofar = sofar && dates ? { last: sofar.last, first: dates.first } : sofar ?? dates;
      if (commits.length < 100 || response.headers.get('X-Next-Page') === '') break;
    }
  } catch {
    return null;
  }
  return sofar ?? NO_COMMITS;
}

/** After this many files in a row the server did not answer for, the rest wait for a later sync. */
const HISTORY_FAILURES = 5;

/** What the server says about the commits of some files, a few files at a time. */
async function fileHistories(remote: Remote, token: string, ref: string, paths: string[]): Promise<Map<string, HistoryAnswer>> {
  const answers = new Map<string, HistoryAnswer>();
  const queue = [...paths];
  let failures = 0;
  const worker = async () => {
    for (let path = queue.shift(); path !== undefined && failures < HISTORY_FAILURES; path = queue.shift()) {
      const answer = remote.provider === 'gitlab' ? await gitlabFileHistory(remote, token, ref, path) : await giteaFileHistory(remote, token, ref, path);
      failures = answer === null ? failures + 1 : 0;
      answers.set(path, answer);
    }
  };
  // A few at a time: a first sync writes every note.
  await Promise.all([worker(), worker(), worker(), worker()]);
  return answers;
}

export type RemoteCheck = { ok: true; branch: string } | { ok: false; problem: string };

/**
 * Asks the server about a GitLab or Gitea/Forgejo repository before anything
 * is saved. A remote that works comes back with its default branch, which is
 * the one to sync (not every repository calls it "main"). One that does not
 * comes back with what is wrong in a sentence. Without this a wrong address, a
 * wrong token, a token with too little scope and a token with too low a role
 * all looked the same: "connected", and nothing synced.
 */
export async function checkRemote(remoteUrl: string, token: string, hint?: SyncProvider): Promise<RemoteCheck> {
  const no = (problem: string): RemoteCheck => ({ ok: false, problem });
  if (hint === 'github' || detectProvider(remoteUrl) === 'github') return no('This is a GitHub address. Use "Connect GitHub" for it.');
  const remote = parseRemote(remoteUrl, hint);
  if (!remote) return no('That does not look like a repository address. Use the HTTPS clone URL, for example https://gitlab.com/you/notes.git');
  try {
    if (remote.provider === 'gitlab') {
      // Any GitLab token may read its own description, whatever its scopes.
      const self = await api(remote, '/personal_access_tokens/self', token);
      if (self.status === 401) return no(`Could not sign in: ${explainStatus('gitlab', 401)}`);
      if (self.ok) {
        const info = await self.json();
        if (!info.granular && Array.isArray(info.scopes) && !info.scopes.includes('api')) {
          return no(`This token has the scope${info.scopes.length === 1 ? '' : 's'} ${info.scopes.join(', ')}. The phone app talks to the GitLab API and needs a token with the "api" scope.`);
        }
      }
    }
    const info = await describeRepository(remote, token);
    const ref = info.default_branch ?? 'main';
    if (remote.provider === 'gitlab') {
      const problem = await gitlabAccessProblem(remote, token, info, ref);
      if (problem) return no(problem);
    }
    return { ok: true, branch: ref };
  } catch (error) {
    if (error instanceof TooManyRequests) return no(error.message);
    const message = error instanceof NoAnswer ? error.reason : error instanceof Error ? error.message : String(error);
    if (message.startsWith('Could not read the repository')) return no(message);
    const plainHttp = remote.baseUrl.startsWith('http://') ? ' The address should start with https://.' : '';
    return no(`Could not reach ${remote.baseUrl} (${message}).${plainHttp} Check the address and the connection. If the server uses a certificate from a private authority, install that CA certificate on the phone first.`);
  }
}

/**
 * One line for the sync status row. With errors it leads with the first one
 * in full, because a bare count ("Errors: 2") gave nothing to act on.
 */
export function describeResult(result: SyncResult): string {
  const counts = `Pulled: ${result.pulled}, Pushed: ${result.pushed}`;
  if (result.errors.length === 0) return counts;
  const first = result.errors[0].replace(/^(Pull|Push) failed: /, '').replace(/\.$/, '');
  const more = result.errors.length > 1 ? ` (and ${result.errors.length - 1} more)` : '';
  return `Sync failed: ${first}${more}. ${counts}`;
}

const markdown = (path: string) => /\.(md|markdown)$/i.test(path) && !path.startsWith('.noteriv/');

export async function pull(vaultPath: string, token: string, remoteUrl: string, branchName?: string, hint?: SyncProvider, onProgress?: OnProgress, options: SyncOptions = {}): Promise<SyncResult> {
  const remote = parseRemote(remoteUrl, hint);
  if (!remote) return { pulled: 0, pushed: 0, errors: ['Unknown Git provider. Choose GitLab or Gitea/Forgejo for self-hosted remotes.'] };
  if (remote.provider === 'github') return GitHub.pull(vaultPath, token, remoteUrl, branchName, onProgress, options);
  const result: SyncResult = { pulled: 0, pushed: 0, errors: [] };
  try {
    const ref = branchName || await branch(remote, token);
    const state = await loadSyncState(vaultPath, remoteUrl, branchName);
    const base = state.files;
    const deleted = await deletionsToSend(vaultPath, state, options);
    // Asked for first: the list and the notes are then those of this commit. A
    // commit made meanwhile moves the branch on, and the next sync looks again.
    const head = await headOf(remote, token, ref);
    const localFiles = await FS.listAllMarkdownFiles(vaultPath);
    const here = notesHere(state, localFiles.map((file) => vaultRelativePath(vaultPath, file.filePath)), (path) => FS.fileExists(vaultFileUri(vaultPath, path)));
    const times = CommitTimes.of(vaultPath, state);
    if (!times?.first && nothingToPull(state, head, new Set([...here, ...(deleted?.paths() ?? [])]))) {
      // Files still waiting for their dates get them all the same.
      const dated = await times?.give(
        (paths) => fileHistories(remote, token, ref, paths),
        () => saveSyncState(vaultPath, remoteUrl, branchName, state),
        (done, total) => onProgress?.({ stage: 'dates', done, total }),
      );
      if (dated) result.dated = dated;
      return result;
    }
    const listed = await listFiles(remote, token, ref, head);
    // A repository with no commits has nothing to give and has deleted nothing:
    // leave every local note alone and let push fill it. It has none of the
    // notes the phone last agreed with it on, so the phone forgets them, and
    // push sends them all.
    if (listed === null) {
      saveSyncState(vaultPath, remoteUrl, branchName, { files: {} });
      return result;
    }
    const files = listed.filter((file) => markdown(file.path));
    const paths = new Set(files.map((file) => file.path));
    // Apply remote deletions only to notes that haven't changed here since the last sync.
    for (const file of localFiles) {
      const path = vaultRelativePath(vaultPath, file.filePath);
      if (path.startsWith('.trash/') || !markdown(path) || paths.has(path)) continue;
      if (shouldDeleteLocal(await FS.readFile(file.filePath), base[path])) {
        FS.deleteFile(file.filePath);
        forget(state, path);
        result.pulled++;
      }
    }
    // A note gone from both sides has nothing left to sync: kept, it would
    // look deleted on the phone at every sync, and send each to the tree.
    for (const path of Object.keys(base)) if (!paths.has(path) && !here.has(path)) forget(state, path);
    const reach = new ServerReach(() => describeRepository(remote, token));
    let done = 0;
    onProgress?.({ stage: 'pull', done, total: files.length });
    for (const file of files) {
      try {
        let local = await readNote(vaultPath, file.path);
        const known = base[file.path];
        let action: PullAction;
        if (local !== null && unchangedOnServer(state, file.path, file.sha)) {
          // The server has the text of the last sync: the phone's copy decides, with nothing to download.
          action = contentHash(local) === known ? 'skip' : 'keep-local';
        } else if (local === null && deleted?.has(file.path, known) && unchangedOnServer(state, file.path, file.sha)) {
          // Deleted here, and the server has the text of the last sync: push deletes it there.
          action = 'keep-local';
        } else {
          const remoteFile = await readRemoteFile(remote, token, head ?? ref, file.path);
          reach.answered();
          // Read again: the editor may have saved the note during the download.
          local = await readNote(vaultPath, file.path);
          action = pullAction(local, remoteFile.content, known, deleted?.has(file.path, contentHash(remoteFile.content)));
          switch (action) {
            case 'skip':
              agree(state, file.path, remoteFile.content, remoteFile.sha);
              break;
            case 'take-remote':
              takeRemote(vaultPath, file.path, local, remoteFile.content);
              agree(state, file.path, remoteFile.content, remoteFile.sha);
              result.pulled++;
              break;
            case 'keep-local':
              break;
            case 'conflict':
              // With the server's text kept beside it, the phone's is an edit of it like any other, for push to send.
              if (await keepConflictCopy(vaultPath, file.path, remoteFile.content)) result.pulled++;
              agree(state, file.path, remoteFile.content, remoteFile.sha);
              break;
          }
        }
        times?.pulled(file.path, action, known !== base[file.path]);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (await reach.failed(error)) {
          result.errors.push(`Pull failed: ${message}`);
          break;
        }
        result.errors.push(`Pull ${file.path}: ${message}`);
      }
      onProgress?.({ stage: 'pull', done: ++done, total: files.length });
    }
    // The phone now has all the server had at `head`, unless a note could not be taken.
    if (head !== null && result.errors.length === 0) state.head = head;
    else delete state.head;
    // Saved before the server is asked for dates: a sync cut off then still finds the files waiting.
    const save = () => saveSyncState(vaultPath, remoteUrl, branchName, state);
    save();
    if (reach.lost) {
      result.unreachable = true;
      return result;
    }
    const dated = await times?.give((paths) => fileHistories(remote, token, ref, paths), save, (done, total) => onProgress?.({ stage: 'dates', done, total }));
    if (dated) result.dated = dated;
  } catch (error) {
    if (error instanceof NoAnswer) result.unreachable = true;
    result.errors.push(`Pull failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return result;
}

export async function push(vaultPath: string, token: string, remoteUrl: string, branchName?: string, hint?: SyncProvider, onProgress?: OnProgress, options: SyncOptions = {}): Promise<SyncResult> {
  const remote = parseRemote(remoteUrl, hint);
  if (!remote) return { pulled: 0, pushed: 0, errors: ['Unknown Git provider. Choose GitLab or Gitea/Forgejo for self-hosted remotes.'] };
  if (remote.provider === 'github') return GitHub.push(vaultPath, token, remoteUrl, branchName, onProgress, options);
  const result: SyncResult = { pulled: 0, pushed: 0, errors: [] };
  try {
    const ref = branchName || await branch(remote, token);
    const state = await loadSyncState(vaultPath, remoteUrl, branchName);
    const base = state.files;
    const deleted = await deletionsToSend(vaultPath, state, options);
    // Only notes new or changed on the phone since they last agreed with the
    // server go up. A note still as it was then has nothing to send, even
    // where the server has moved on: pull takes that, and sending the old
    // text would undo it.
    const changed: { path: string; content: string }[] = [];
    for (const file of await FS.listAllMarkdownFiles(vaultPath)) {
      const path = vaultRelativePath(vaultPath, file.filePath);
      if (!markdown(path)) continue;
      const content = await FS.readFile(file.filePath);
      if (content !== null && contentHash(content) !== base[path]) changed.push({ path, content });
    }
    const total = changed.length + (deleted?.paths().length ?? 0);
    if (total === 0) return result;
    const files = new Map(((await listFiles(remote, token, ref)) ?? []).map((file) => [file.path, file]));
    const reach = new ServerReach(() => describeRepository(remote, token));
    let done = 0;
    let stopped = false;
    const oneDone = () => onProgress?.({ stage: 'push', done: ++done, total });
    onProgress?.({ stage: 'push', done, total });
    for (const { path, content } of changed) {
      try {
        const existing = files.get(path);
        // Unless the server has the text of the last sync, see what it has: the same text needs no upload.
        if (existing && !unchangedOnServer(state, path, existing.sha)) {
          const remoteFile = await readRemoteFile(remote, token, ref, path);
          if (remoteFile.content === content) {
            agree(state, path, content, remoteFile.sha);
            continue;
          }
          // A text the phone has not seen: the pull before this failed, or it was sent since. The next pull takes it.
          if (contentHash(remoteFile.content) !== base[path]) continue;
        }
        const sha = await writeRemoteFile(remote, token, ref, path, content, existing?.sha);
        agree(state, path, content, sha);
        files.set(path, { path, sha });
        reach.answered();
        result.pushed++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (await reach.failed(error)) {
          result.errors.push(`Push failed: ${message}`);
          stopped = true;
          break;
        }
        result.errors.push(`Push ${path}: ${message}`);
      } finally {
        oneDone();
      }
    }
    const save = () => saveSyncState(vaultPath, remoteUrl, branchName, state);
    // After the uploads: a renamed note goes from its old name once the server has the new one.
    if (deleted && !stopped) {
      const byCommit = remote.provider === 'gitlab';
      await sendDeletions(deleted, state, new Map([...files].map(([path, file]) => [path, file.sha])), {
        bySha: !byCommit,
        read: async (path) => {
          const { content, sha, commit } = await readRemoteFile(remote, token, ref, path);
          return { content, version: byCommit ? commit : sha };
        },
        remove: (path, version) => deleteRemoteFile(remote, token, ref, path, version),
      }, save, reach, result, oneDone);
    }
    save();
    if (reach.lost) result.unreachable = true;
  } catch (error) {
    if (error instanceof NoAnswer) result.unreachable = true;
    result.errors.push(`Push failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return result;
}

export async function sync(vaultPath: string, token: string, remote: string, branch?: string, hint?: SyncProvider, onProgress?: OnProgress, options: SyncOptions = {}): Promise<SyncResult> {
  const pulled = await pull(vaultPath, token, remote, branch, hint, onProgress, options);
  // A server that could not be reached would not take the changes either.
  if (pulled.unreachable) return pulled;
  const pushed = await push(vaultPath, token, remote, branch, hint, onProgress, options);
  return {
    pulled: pulled.pulled,
    pushed: pushed.pushed,
    errors: [...pulled.errors, ...pushed.errors],
    ...(pulled.dated ? { dated: pulled.dated } : {}),
    ...(pushed.unreachable ? { unreachable: true } : {}),
  };
}

export async function freshClone(vaultPath: string, token: string, remoteUrl: string, branch?: string, hint?: SyncProvider, onProgress?: OnProgress): Promise<SyncResult> {
  const remote = parseRemote(remoteUrl, hint);
  if (remote?.provider === 'github') return GitHub.freshClone(vaultPath, token, remoteUrl, branch, onProgress);
  return { pulled: 0, pushed: 0, errors: ['Fresh Clone is currently available for GitHub remotes only. Use Sync Now for this provider.'] };
}
