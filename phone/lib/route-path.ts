import * as FS from '@/lib/file-system';

/**
 * The URI of the file a page was opened with, from the page's parameter. The
 * router gives a parameter decoded: "C%23%20notes.md" comes back as
 * "C# notes.md". Read as a URI that is a file called "C", and a "%" in a name
 * is no better, so such a note opened empty. The encoded form is taken when
 * there is a file by it. Without one the parameter stays as it came: not
 * every page hands over an encoded path.
 */
export function routedUri(path: string): string {
  const [, scheme, rest] = path.match(/^(file:\/\/)(.*)$/s) ?? [];
  if (scheme === undefined) return path;
  const encoded = scheme + rest.split('/').map(encodeURIComponent).join('/');
  return FS.fileExists(encoded) ? encoded : path;
}
