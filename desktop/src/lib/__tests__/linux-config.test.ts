import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import linux from "../../../src-tauri/tauri.linux.conf.json";

const read = (name: string) => readFileSync(new URL(`../../../src-tauri/${name}`, import.meta.url), "utf8");
const entry = (text: string) =>
  Object.fromEntries(
    text
      .split("\n")
      .filter((line) => /^[A-Z][\w-]*=/.test(line))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])
  );
const opens = (text: string) => entry(text).MimeType.split(";").filter(Boolean);

// Noteriv is in a file manager's "Open with" menu for Markdown files and for
// folders (issues 130 and 131) through what its desktop entries claim.
describe("the Open With entries on Linux", () => {
  const { deb, rpm, appimage } = linux.bundle.linux;
  const [[path, source], ...rest] = Object.entries(appimage.files);
  const second = Object.entries(deb.files);

  it("are a second entry in the .deb and the .rpm, that is not a default", () => {
    expect(rpm).toEqual(deb);
    expect(second).toHaveLength(1);
    const text = read(second[0][1]);
    expect(opens(text)).toEqual(["text/markdown", "inode/directory"]);
    expect(entry(text)).toMatchObject({ NoDisplay: "true", InitialPreference: "0" });
  });

  it("are part of the AppImage's only entry, which takes the place of Tauri's", () => {
    expect(rest).toEqual([]);
    expect(path).toBe("/usr/share/applications/Noteriv.desktop");
    const own = entry(read(source));
    expect(opens(read(source))).toEqual(["x-scheme-handler/noteriv", "text/markdown", "inode/directory"]);
    expect(own.InitialPreference).toBe("0");
    // A manager puts it in the menu as the app.
    expect(own).not.toHaveProperty("NoDisplay");
    // With the file or folder that was opened handed on.
    expect(own.Exec).toBe("noteriv %u");
  });
});
