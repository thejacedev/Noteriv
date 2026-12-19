/**
 * The few file calls the app's own code makes through `window.electronAPI`,
 * done with Node. They answer the way the desktop app's Rust commands do
 * (`commands_fs.rs`), so the app's trash code works here unchanged: a
 * listing leaves out names that start with a dot and gives times in whole
 * milliseconds, a missing file reads as null, and a failure is `false`
 * rather than an error.
 */

import fs from "fs";
import path from "path";

const millis = (time) => (Number.isFinite(time) ? Math.floor(time) : 0);

export const nodeApi = {
  async readDir(dirPath) {
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return [];
    }
    const out = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dirPath, entry.name);
      let stat = null;
      try {
        stat = fs.statSync(full);
      } catch {}
      const mtime = stat ? millis(stat.mtimeMs) : 0;
      const created = stat ? millis(stat.birthtimeMs) : 0;
      out.push({
        name: entry.name,
        path: full,
        isDirectory: stat ? stat.isDirectory() : entry.isDirectory(),
        mtime,
        ctime: created === 0 ? mtime : created,
      });
    }
    out.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      const x = a.name.toLowerCase();
      const y = b.name.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
    return out;
  },

  async readFile(filePath) {
    try {
      return fs.readFileSync(filePath, "utf-8");
    } catch {
      return null;
    }
  },

  async writeFile(filePath, content) {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content, "utf-8");
      return true;
    } catch {
      return false;
    }
  },

  async createDir(dirPath) {
    try {
      fs.mkdirSync(dirPath, { recursive: true });
      return true;
    } catch {
      return false;
    }
  },

  async deleteFile(filePath) {
    try {
      fs.unlinkSync(filePath);
      return true;
    } catch {
      return false;
    }
  },

  async deleteDir(dirPath) {
    try {
      fs.rmSync(dirPath, { recursive: true });
      return true;
    } catch {
      return false;
    }
  },

  async rename(oldPath, newPath) {
    try {
      fs.renameSync(oldPath, newPath);
      return true;
    } catch {
      return false;
    }
  },
};

/** Let the app's code find these where it looks for them. */
export function installNodeApi() {
  if (!globalThis.window) globalThis.window = {};
  globalThis.window.electronAPI = nodeApi;
}
