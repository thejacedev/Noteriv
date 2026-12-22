// Stand-in for lib/file-times-native.ts (the Android module that reads a
// file's access time). It answers from the stand-in file system, which keeps
// the time a file was made as its access time, as a phone does. A test can
// turn it off, as on an iPhone, which has no such module.
import { accessTimeOf } from './file-system.mjs';

export const device = { hasModule: true };

export function accessTime(path) {
  return device.hasModule ? accessTimeOf(path) : undefined;
}
