import { afterEach, describe, expect, it, vi } from "vitest";
import { applySettings, DEFAULT_SETTINGS } from "../settings";
import { Vim } from "@replit/codemirror-vim";
import { linkInLine, typedWithAltGr, vimModeName } from "../vim-mode";
import { currentVimMode, onVimModeChange, onVimSettingChange, setVimMode, showVimMode, vimModeEditor, vimWanted } from "../vim-store";

describe("the Vim mode setting", () => {
  afterEach(() => {
    setVimMode(false);
    vi.unstubAllGlobals();
  });

  it("is off until it is turned on, and is applied with the other settings", () => {
    expect(DEFAULT_SETTINGS.vimMode).toBe(false);
    vi.stubGlobal("document", { documentElement: { style: { setProperty: () => {}, removeProperty: () => {} } } });
    vi.stubGlobal("window", {});
    applySettings({ ...DEFAULT_SETTINGS, vimMode: true });
    expect(vimWanted()).toBe(true);
    applySettings(DEFAULT_SETTINGS);
    expect(vimWanted()).toBe(false);
  });

  it("takes only a true for on, and tells the editors when it changes", () => {
    const told = vi.fn();
    const stop = onVimSettingChange(told);
    for (const value of [undefined, null, "yes", 1]) setVimMode(value);
    expect(vimWanted()).toBe(false);
    expect(told).not.toHaveBeenCalled();
    setVimMode(true);
    setVimMode(true);
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    setVimMode(false);
    expect(told).toHaveBeenCalledTimes(1);
  });
});

describe("the mode that is shown", () => {
  it("is that of the editor used last, until that editor is gone", () => {
    const told = vi.fn();
    const stop = onVimModeChange(told);
    const left = {};
    const right = {};
    showVimMode(left, "NORMAL");
    showVimMode(left, "NORMAL");
    expect(told).toHaveBeenCalledTimes(1);
    showVimMode(right, "INSERT");
    expect([currentVimMode(), vimModeEditor()]).toEqual(["INSERT", right]);
    showVimMode(left, null);
    expect(currentVimMode()).toBe("INSERT");
    showVimMode(right, null);
    expect([currentVimMode(), vimModeEditor()]).toEqual([null, null]);
    stop();
  });

  it("has Vim's names", () => {
    expect([["normal"], ["insert"], ["replace"], ["visual", ""], ["visual", "linewise"], ["visual", "blockwise"]].map(([m, s]) => vimModeName(m, s))).toEqual([
      "NORMAL", "INSERT", "REPLACE", "VISUAL", "V-LINE", "V-BLOCK",
    ]);
  });
});

describe("a key typed with AltGr", () => {
  const press = (key: string, held: string[]) =>
    ({ key, code: "Digit7", ctrlKey: held.includes("Control"), altKey: held.includes("Alt"), shiftKey: false, metaKey: false, getModifierState: (name: string) => held.includes(name) }) as unknown as KeyboardEvent;
  const name = (event: KeyboardEvent) => Vim.vimKeyFromEvent(typedWithAltGr(event));

  it("is the character it types, also where Windows says Ctrl and Alt are held", () => {
    expect(Vim.vimKeyFromEvent(press("{", ["Control", "Alt", "AltGraph"]))).toBe("<C-A-{>");
    expect(name(press("{", ["Control", "Alt", "AltGraph"]))).toBe("{");
    expect(name(press("{", ["AltGraph"]))).toBe("{");
  });

  it("is not a real Ctrl+Alt, or a key that types nothing", () => {
    expect(name(press("k", ["Control", "Alt"]))).toBe("<C-A-k>");
    expect(name(press("ArrowLeft", ["Control", "Alt", "AltGraph"]))).toBe("<C-A-Left>");
    expect(name(press("d", ["Control"]))).toBe("<C-d>");
  });
});

describe("the link gd follows", () => {
  const line = "see [[Plan#Next|the plan]] and [web](https://a.b/c_(d)) or [![p](x.png)](Other%20note.md)";
  const at = (text: string) => linkInLine(line, line.indexOf(text));

  it("is the one the cursor is in, from its first character to its last", () => {
    expect(at("[[Plan")).toEqual({ kind: "wiki", target: "Plan#Next" });
    expect(at("] and")).toEqual({ kind: "wiki", target: "Plan#Next" });
    expect(at("web")).toEqual({ kind: "markdown", destination: "https://a.b/c_(d)" });
    expect(at("x.png")).toEqual({ kind: "markdown", destination: "Other%20note.md" });
  });

  it("is none beside a link", () => {
    expect(at("see")).toBeNull();
    expect(at(" and")).toBeNull();
    expect(linkInLine("", 0)).toBeNull();
  });
});
