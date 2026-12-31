import * as GitSync from '@/lib/provider-sync';

import { fakeGitea } from './fake-gitea.mjs';
import { fakeGitHub } from './fake-github.mjs';
import { fakeGitLab } from './fake-gitlab.mjs';

/** The servers the phone app syncs with over their APIs. Forgejo answers as Gitea does. */
export const KINDS = ['github', 'gitea', 'gitlab'];

const DATE = '2025-01-01T00:00:00Z';

/**
 * A server of one kind with one repository in it, behind the same few calls
 * for each, for tests of what sync does whichever server it talks to.
 * `files` are its first notes. Sync runs through lib/provider-sync.ts, as
 * the app runs it.
 */
export function gitServer(kind, vaultPath, files = {}, repository = 'me/notes') {
  const server = { github: fakeGitHub, gitea: fakeGitea, gitlab: fakeGitLab }[kind]();
  const token = { github: () => server.addToken('t'), gitea: () => server.token('t'), gitlab: () => server.token('t', ['api']) }[kind]();
  let repo;
  if (kind === 'github') for (const [path, text] of Object.entries(files)) server.commit(repository, path, text, DATE);
  else repo = kind === 'gitea' ? server.repo(repository, files) : server.project(repository, files);
  const url = kind === 'github' ? server.remote(repository) : server.url(repository);
  const run = (operation) => (...rest) => GitSync[operation](vaultPath, token, url, 'main', kind, ...rest);
  return {
    kind,
    url,
    token,
    fetch: server.fetch,
    requests: server.requests,
    pull: run('pull'),
    push: run('push'),
    sync: run('sync'),
    /** Another device writes a note and pushes. */
    write: (path, text) => server.commit(repository, path, text, DATE),
    /** Another device deletes a note and pushes. */
    remove(path) {
      if (!repo) return server.remove(repository, path);
      repo.files.delete(path);
      repo.commits++;
    },
    /** What the server has for a note, or undefined. */
    read: (path) => (repo ? repo.files.get(path) : server.file(repository, path)),
  };
}

const LIST = /\/git\/trees\/|\/repository\/tree\?/;

/** Whether a request asks for the list of files. */
export const asksForList = (url) => LIST.test(String(url));

/** Whether a request asks for the text of a note, or sends one: every server has the note's path in the address, with "/" encoded or not. */
export const isAbout = (url, path) => [path, encodeURIComponent(path)].some((name) => new RegExp(`/(contents|files)/${name.replace(/[.\\]/g, '\\$&')}(/raw)?(\\?|$)`).test(String(url)));
