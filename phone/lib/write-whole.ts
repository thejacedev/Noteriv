import * as FS from '@/lib/file-system';
import { accessTime, setFileTimes } from '@/lib/file-times-native';

/** The new text's name until it takes the note's place. The app's lists do not show it, and WebDAV sync clears away one left behind. */
const PART_NAME = '.saving.noteriv-part';

/**
 * Write a note so that its file always holds either the old text or all of
 * the new one. False when it could not be written; the file is then as it was.
 *
 * The system empties a file before it writes into it. On a phone with no
 * room left the write then fails, and the note stayed behind empty: the next
 * sync took that for an edit, and emptied the note on the server too. So the
 * new text goes into a file of its own first, which then takes the note's
 * place.
 */
export function writeWhole(fileUri: string, content: string): boolean {
  // Moving a file onto a folder would remove the folder and all in it.
  if (FS.dirExists(fileUri)) return false;
  const part = fileUri.slice(0, fileUri.lastIndexOf('/') + 1) + PART_NAME;
  // On Android the access time is when the file was made (lib/created-dates.ts), so the note keeps it.
  const accessed = accessTime(fileUri);
  try {
    if (!FS.writeFile(part, content)) throw new Error('no room');
    FS.replaceFile(part, fileUri);
  } catch {
    FS.deleteFile(part);
    return false;
  }
  if (accessed !== undefined) setFileTimes(fileUri, { accessed });
  return true;
}
