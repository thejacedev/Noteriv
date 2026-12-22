/**
 * When a file was last read, from the native code in
 * `modules/noteriv-file-times`, which exists on Android only. In the storage
 * the app keeps its vaults in, that is when the file was made: see
 * lib/created-dates.ts. Elsewhere there is no such time and the answer is
 * undefined.
 *
 * It lives in a file of its own so the tests, which do not run on a phone,
 * can put a stand-in in its place.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

interface NativeModule {
  accessTime(path: string): number | null;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModule>('NoterivFileTimes') : null;

/** A file's access time in milliseconds, given its path on the device (not a file:// URI). */
export function accessTime(path: string): number | undefined {
  try {
    return native?.accessTime(path) ?? undefined;
  } catch {
    return undefined;
  }
}
