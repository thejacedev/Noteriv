import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import base from "../../../src-tauri/tauri.conf.json";
import windows from "../../../src-tauri/tauri.windows.conf.json";

// `tauri.windows.conf.json` is laid over `tauri.conf.json` when the app is
// built for Windows. A list in it replaces the list under it, so the main
// window is written out a second time there. This keeps the two the same.
describe("the Windows settings", () => {
  it("repeat every window as it is, with the app's own file drop off", () => {
    expect(windows.app.windows).toEqual(base.app.windows.map((w) => ({ ...w, dragDropEnabled: false })));
  });

  it("change nothing else", () => {
    expect(Object.keys(windows).sort()).toEqual(["$schema", "app", "bundle"]);
    expect(Object.keys(windows.app)).toEqual(["windows"]);
    // The two installers' entries in Explorer's menus, and nothing else of the bundle.
    expect(Object.keys(windows.bundle)).toEqual(["windows"]);
    expect(Object.keys(windows.bundle.windows).sort()).toEqual(["nsis", "wix"]);
  });

  it("leave the app's own file drop on everywhere else", () => {
    for (const w of base.app.windows) expect("dragDropEnabled" in w).toBe(false);
  });
});

// Both installers put Noteriv in Explorer's menus (issues 130 and 131), each
// in its own language. They have to write the same keys.
describe("the entries in Explorer's menus", () => {
  const file = (name: string) => readFileSync(new URL(`../../../src-tauri/windows/${name}`, import.meta.url), "utf8");
  const nsis = file("open-with.nsh");
  const wix = file("open-with.wxs");
  const written = [...nsis.matchAll(/^\s*WriteRegStr SHCTX "([^"]+)" "([^"]*)" (.*)$/gm)].map(([, key, name, value]) => [
    key,
    name,
    value.slice(1, -1).replace(/\$\\"/g, '"').replace("$INSTDIR\\${MAINBINARYNAME}.exe", "EXE"),
  ]);

  it("are the same from the setup program and the MSI", () => {
    const attribute = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? "";
    const fromWix = [...wix.matchAll(/<RegistryValue [^>]*>/g)].map(([tag]) => [
      attribute(tag, "Key"),
      attribute(tag, "Name"),
      attribute(tag, "Value").replace(/&quot;/g, '"').replace("[INSTALLDIR]noteriv.exe", "EXE"),
    ]);
    expect(written).toHaveLength(8);
    expect(fromWix).toEqual(written);
  });

  it("never set the program that opens .md files", () => {
    for (const [key, name] of written) {
      if (/\\\.(md|markdown)/.test(key)) expect([key.split("\\").pop(), name]).toEqual(["OpenWithProgids", "Noteriv.Markdown"]);
    }
  });

  it("are all taken away again, and nothing that is shared is", () => {
    const removed = [...nsis.matchAll(/^\s*DeleteReg(Key|Value) SHCTX "([^"]+)"/gm)].map(([, , key]) => key);
    for (const [key] of written) expect(removed.some((r) => key === r || key.startsWith(`${r}\\`))).toBe(true);
    const whole = [...nsis.matchAll(/^\s*DeleteRegKey SHCTX "([^"]+)"/gm)].map(([, key]) => key.split("\\").pop());
    expect(whole.sort()).toEqual(["Noteriv", "Noteriv.Markdown"]);
  });
});
