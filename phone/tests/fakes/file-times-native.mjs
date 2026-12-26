// Stand-in for lib/file-times-native.ts (the Android module that reads and
// sets a file's times). It works on the stand-in file system, which keeps
// the time a file was made as its access time, as a phone does. A test can
// turn it off, as on an iPhone, which has no such module.
import { accessTimeOf, setTimesOf } from './file-system.mjs';

export const device = { hasModule: true };

/** The module takes paths on the device; lib/file-times-native.ts takes file:// URIs and decodes each part once. */
const devicePath = (uri) => uri.replace(/^file:\/\//, '').split('/').map((part) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}).join('/');

export function accessTime(uri) {
  return device.hasModule ? accessTimeOf(devicePath(uri)) : undefined;
}

export function canSetFileTimes() {
  return device.hasModule;
}

export function setFileTimes(uri, times) {
  return device.hasModule && setTimesOf(devicePath(uri), times);
}
