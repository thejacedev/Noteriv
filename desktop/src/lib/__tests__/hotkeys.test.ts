import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_HOTKEYS,
  eventToKeyString,
  isAppHotkey,
  matchesHotkey,
  mergeHotkeys,
  setActiveHotkeys,
  tabNumberOf,
  vaultNumberOf,
} from "../hotkeys";

function press(
  key: string,
  mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean; code?: string } = {}
): KeyboardEvent {
  return {
    key,
    code: mods.code ?? "",
    ctrlKey: !!mods.ctrl,
    metaKey: !!mods.meta,
    shiftKey: !!mods.shift,
    altKey: !!mods.alt,
  } as KeyboardEvent;
}

describe("isAppHotkey", () => {
  afterEach(() => setActiveHotkeys(DEFAULT_HOTKEYS));

  it("claims keys bound to app actions", () => {
    expect(isAppHotkey(press("g", { ctrl: true }))).toBe(true); // graph view
    expect(isAppHotkey(press("d", { ctrl: true }))).toBe(true); // daily note
    expect(isAppHotkey(press("G", { ctrl: true, shift: true }))).toBe(true); // sync
  });

  it("leaves find, undo and redo to the editor", () => {
    expect(isAppHotkey(press("f", { ctrl: true }))).toBe(false);
    expect(isAppHotkey(press("z", { ctrl: true }))).toBe(false);
    expect(isAppHotkey(press("Z", { ctrl: true, shift: true }))).toBe(false);
  });

  it("ignores ordinary typing and unbound combinations", () => {
    expect(isAppHotkey(press("g"))).toBe(false);
    expect(isAppHotkey(press("Enter"))).toBe(false);
    expect(isAppHotkey(press("j", { ctrl: true, alt: true }))).toBe(false);
  });

  it("follows rebinding", () => {
    setActiveHotkeys(
      DEFAULT_HOTKEYS.map((b) => (b.action === "graphView" ? { ...b, keys: "Ctrl+Alt+G" } : b))
    );
    expect(isAppHotkey(press("g", { ctrl: true }))).toBe(false);
    expect(isAppHotkey(press("g", { ctrl: true, alt: true }))).toBe(true);
  });
});

describe("matchesHotkey", () => {
  it("matches the Space key (issue 91)", () => {
    expect(matchesHotkey(press(" ", { ctrl: true, code: "Space" }), "Ctrl+Space")).toBe(true);
    expect(matchesHotkey(press(" ", { shift: true, code: "Space" }), "Shift+Space")).toBe(true);
    expect(matchesHotkey(press(" ", { ctrl: true, shift: true, code: "Space" }), "Ctrl+Shift+Space")).toBe(true);
    // Without a code, as a synthetic event may have it.
    expect(matchesHotkey(press(" ", { ctrl: true }), "Ctrl+Space")).toBe(true);
    expect(matchesHotkey(press(" ", { code: "Space" }), "Ctrl+Space")).toBe(false);
  });

  it("matches Ctrl+Shift+Tab when WebKitGTK gives no key name (issue 97)", () => {
    expect(matchesHotkey(press("Unidentified", { ctrl: true, shift: true, code: "Tab" }), "Ctrl+Shift+Tab")).toBe(true);
    expect(matchesHotkey(press("Tab", { ctrl: true, shift: true, code: "Tab" }), "Ctrl+Shift+Tab")).toBe(true);
    expect(matchesHotkey(press("Unidentified", { ctrl: true, shift: true, code: "Tab" }), "Ctrl+Tab")).toBe(false);
  });

  it("matches a digit by its key where the layout types something else", () => {
    // French AZERTY: the key marked 1 types "&".
    expect(matchesHotkey(press("&", { ctrl: true, code: "Digit1" }), "Ctrl+1")).toBe(true);
    // macOS: Cmd+Option+1 types "¡".
    expect(matchesHotkey(press("\u00a1", { meta: true, alt: true, code: "Digit1" }), "Ctrl+Alt+1")).toBe(true);
    expect(matchesHotkey(press("1", { ctrl: true, code: "Digit1" }), "Ctrl+1")).toBe(true);
    expect(matchesHotkey(press("1", { ctrl: true, alt: true, code: "Digit1" }), "Ctrl+Alt+1")).toBe(true);
  });

  it("leaves AltGr characters to be typed (Ctrl and Alt both held on Windows)", () => {
    // German: AltGr+7 types "{" and arrives as Ctrl+Alt+7.
    expect(matchesHotkey(press("{", { ctrl: true, alt: true, code: "Digit7" }), "Ctrl+Alt+7")).toBe(false);
    expect(matchesHotkey(press("\u00b2", { ctrl: true, alt: true, code: "Digit2" }), "Ctrl+Alt+2")).toBe(false);
  });

  it("keeps letters on the user's own layout", () => {
    // AZERTY: the key where QWERTY has Q is A, and types "a".
    expect(matchesHotkey(press("a", { ctrl: true, code: "KeyQ" }), "Ctrl+A")).toBe(true);
    expect(matchesHotkey(press("a", { ctrl: true, code: "KeyQ" }), "Ctrl+Q")).toBe(false);
  });

  it("matches Ctrl+Shift+\\, whose key types a bar with Shift", () => {
    expect(matchesHotkey(press("|", { ctrl: true, shift: true, code: "Backslash" }), "Ctrl+Shift+\\")).toBe(true);
    expect(matchesHotkey(press("\\", { ctrl: true, code: "Backslash" }), "Ctrl+\\")).toBe(true);
    expect(matchesHotkey(press("|", { ctrl: true, shift: true, code: "Backslash" }), "Ctrl+\\")).toBe(false);
    // German: that key types "#", and AltGr with the one beside Y types the bar.
    expect(matchesHotkey(press("'", { ctrl: true, shift: true, code: "Backslash" }), "Ctrl+Shift+\\")).toBe(false);
    expect(matchesHotkey(press("|", { ctrl: true, alt: true, code: "IntlBackslash" }), "Ctrl+\\")).toBe(false);
  });

  it("does not take Shift+1 for 1", () => {
    expect(matchesHotkey(press("!", { ctrl: true, shift: true, code: "Digit1" }), "Ctrl+1")).toBe(false);
  });
});

describe("eventToKeyString", () => {
  it("records Space", () => {
    expect(eventToKeyString(press(" ", { ctrl: true, code: "Space" }))).toBe("Ctrl+Space");
    expect(eventToKeyString(press(" ", { shift: true, code: "Space" }))).toBe("Shift+Space");
  });

  it("names a key WebKitGTK leaves unnamed by where it is (issue 97)", () => {
    expect(eventToKeyString(press("Unidentified", { ctrl: true, shift: true, code: "Tab" }))).toBe("Ctrl+Shift+Tab");
    expect(eventToKeyString(press("Unidentified", { ctrl: true, code: "KeyK" }))).toBe("Ctrl+K");
    expect(eventToKeyString(press("Unidentified", { ctrl: true, code: "Digit4" }))).toBe("Ctrl+4");
    expect(eventToKeyString(press("Unidentified", { ctrl: true, code: "IntlBackslash" }))).toBe(null);
  });

  it("records what it matches", () => {
    for (const e of [
      press(" ", { ctrl: true, code: "Space" }),
      press("Unidentified", { ctrl: true, shift: true, code: "Tab" }),
      press("3", { ctrl: true, alt: true, code: "Digit3" }),
    ]) {
      const keys = eventToKeyString(e);
      expect(keys && matchesHotkey(e, keys)).toBe(true);
    }
  });
});

describe("tab and vault numbers (issues 95, 96)", () => {
  afterEach(() => setActiveHotkeys(DEFAULT_HOTKEYS));

  it("binds Ctrl+1 to Ctrl+9 and Ctrl+Alt+1 to Ctrl+Alt+9", () => {
    for (let n = 1; n <= 9; n++) {
      expect(DEFAULT_HOTKEYS.find((b) => b.action === `goToTab${n}`)?.keys).toBe(`Ctrl+${n}`);
      expect(DEFAULT_HOTKEYS.find((b) => b.action === `switchToVault${n}`)?.keys).toBe(`Ctrl+Alt+${n}`);
    }
    expect(tabNumberOf("goToTab9")).toBe(9);
    expect(vaultNumberOf("switchToVault3")).toBe(3);
    expect(tabNumberOf("nextTab")).toBe(null);
    expect(vaultNumberOf("goToTab1")).toBe(null);
  });

  it("no older default already uses those keys", () => {
    const numbered = (a: string) => tabNumberOf(a as never) !== null || vaultNumberOf(a as never) !== null;
    const older = DEFAULT_HOTKEYS.filter((b) => !numbered(b.action) && b.keys).map((b) => b.keys.toLowerCase());
    for (const b of DEFAULT_HOTKEYS.filter((b) => numbered(b.action))) {
      expect(older).not.toContain(b.keys.toLowerCase());
    }
  });

  it("gives way to a key the user already gave another action", () => {
    const merged = mergeHotkeys({ graphView: "Ctrl+2", dailyNote: "Ctrl+Alt+5" });
    expect(merged.find((b) => b.action === "goToTab2")?.keys).toBe("");
    expect(merged.find((b) => b.action === "switchToVault5")?.keys).toBe("");
    expect(merged.find((b) => b.action === "goToTab1")?.keys).toBe("Ctrl+1");
    expect(merged.find((b) => b.action === "graphView")?.keys).toBe("Ctrl+2");
  });

  it("gives Ctrl+Shift+T to Undo Close Tab and Pin/Unpin Tab a key of its own (issue 107)", () => {
    const merged = mergeHotkeys({});
    expect(merged.find((b) => b.action === "reopenClosedTab")?.keys).toBe("Ctrl+Shift+T");
    expect(merged.find((b) => b.action === "togglePinTab")?.keys).toBe("Ctrl+Shift+A");
    const keys = DEFAULT_HOTKEYS.filter((b) => b.keys).map((b) => b.keys.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("leaves Ctrl+Shift+T and Ctrl+Shift+A with an action the user gave them", () => {
    const merged = mergeHotkeys({ insertTable: "Ctrl+Shift+T", graphView: "Ctrl+Shift+A" });
    expect(merged.find((b) => b.action === "reopenClosedTab")?.keys).toBe("");
    expect(merged.find((b) => b.action === "togglePinTab")?.keys).toBe("");
    expect(merged.find((b) => b.action === "insertTable")?.keys).toBe("Ctrl+Shift+T");
    expect(mergeHotkeys({ togglePinTab: "Ctrl+Shift+Y" }).find((b) => b.action === "togglePinTab")?.keys).toBe("Ctrl+Shift+Y");
  });

  it("gives Recent Notes Ctrl+J, unless the user gave it to something else (issue 138)", () => {
    const keysOf = (saved: Parameters<typeof mergeHotkeys>[0]) => mergeHotkeys(saved).find((b) => b.action === "recentNotes")?.keys;
    expect(keysOf({})).toBe("Ctrl+J");
    expect(keysOf({ insertTable: "ctrl+j" })).toBe("");
    expect(keysOf({ recentNotes: "Ctrl+Alt+J" })).toBe("Ctrl+Alt+J");
  });

  it("keeps the user's own binding for a numbered action", () => {
    const merged = mergeHotkeys({ goToTab1: "Ctrl+Shift+1" });
    expect(merged.find((b) => b.action === "goToTab1")?.keys).toBe("Ctrl+Shift+1");
  });

  it("are app keys, so the editor leaves them alone", () => {
    expect(isAppHotkey(press("4", { ctrl: true, code: "Digit4" }))).toBe(true);
    expect(isAppHotkey(press("2", { ctrl: true, alt: true, code: "Digit2" }))).toBe(true);
    expect(isAppHotkey(press("4", { code: "Digit4" }))).toBe(false);
  });
});
