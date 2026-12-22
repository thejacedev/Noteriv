/**
 * A file's access time, and a way to set its times, from the native code in
 * `modules/noteriv-file-times`, which exists on Android only. In the storage
 * the app keeps its vaults in, the access time is when the file was made:
 * see lib/created-dates.ts. Elsewhere there is no such time, the answer is
 * undefined, and times cannot be set.
 *
 * It lives in a file of its own so the tests, which do not run on a phone,
 * can put a stand-in in its place.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

interface NativeModule {
  accessTime(path: string): number | null;
  setTimes?(path: string, modified: number | null, accessed: number | null): boolean;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModule>('NoterivFileTimes') : null;

/**
 * The path on the device of a file:// URI, which is what the native module
 * takes. The URIs of the app's files are percent-encoded once
 * (`My%20Notes/Idea.md`), so each part is decoded once; a part that is not
 * valid encoding is taken as it is.
 */
function devicePath(uri: string): string {
  return uri.replace(/^file:\/\//, '').split('/').map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  }).join('/');
}

/** A file's access time in milliseconds, given its file:// URI. */
export function accessTime(uri: string): number | undefined {
  try {
    return native?.accessTime(devicePath(uri)) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Whether this device can set a file's times. */
export function canSetFileTimes(): boolean {
  return typeof native?.setTimes === 'function';
}

/**
 * Set a file's modification and access times, in milliseconds, given its
 * file:// URI. A time left out stays as it is. True when it was done.
 */
export function setFileTimes(uri: string, times: { modified?: number; accessed?: number }): boolean {
  try {
    return native?.setTimes?.(devicePath(uri), times.modified ?? null, times.accessed ?? null) ?? false;
  } catch {
    return false;
  }
}
