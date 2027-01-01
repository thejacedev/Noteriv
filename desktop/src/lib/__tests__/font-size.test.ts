import { describe, expect, it } from "vitest";
import { FONT_SIZE_DEFAULT, FONT_SIZE_MAX, FONT_SIZE_MIN, fontSizeKeyDirection, stepFontSize } from "../font-size";

describe("stepFontSize", () => {
  it("steps one pixel and stops at the ends", () => {
    expect(stepFontSize(15, 1)).toBe(16);
    expect(stepFontSize(15, -1)).toBe(14);
    expect(stepFontSize(FONT_SIZE_MAX, 1)).toBe(FONT_SIZE_MAX);
    expect(stepFontSize(FONT_SIZE_MIN, -1)).toBe(FONT_SIZE_MIN);
  });

  it("goes back to the default and handles bad values", () => {
    expect(stepFontSize(22, 0)).toBe(FONT_SIZE_DEFAULT);
    expect(stepFontSize(Number.NaN, 1)).toBe(FONT_SIZE_DEFAULT + 1);
  });
});

describe("fontSizeKeyDirection", () => {
  const press = (key: string, more: Partial<KeyboardEvent> = {}) =>
    fontSizeKeyDirection({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key, code: "", ...more });

  it("reads Ctrl+Shift+. and Ctrl+Shift+, from the key or the layout's code", () => {
    expect(press(">", { code: "Period" })).toBe(1);
    expect(press(";", { code: "Period" })).toBe(1);
    expect(press("<", { code: "Comma" })).toBe(-1);
    expect(press(":", { code: "Comma" })).toBe(-1);
    expect(press(".", { code: "" })).toBe(1);
    expect(press(",", { code: "" })).toBe(-1);
  });

  it("reads Ctrl+Shift+0 and Cmd on macOS", () => {
    expect(press(")", { code: "Digit0" })).toBe(0);
    expect(press(")", { ctrlKey: false, metaKey: true, code: "Digit0" })).toBe(0);
  });

  it("finds the comma on a French keyboard", () => {
    expect(press("?", { code: "KeyM" })).toBe(-1);
    expect(press(".", { code: "Comma" })).toBe(1);
    expect(press("0", { code: "Digit0" })).toBe(0);
  });

  it("leaves letters in these places to their own shortcuts", () => {
    // Ctrl+Shift+V and Ctrl+Shift+W on a Dvorak keyboard.
    expect(press("V", { code: "Period" })).toBeNull();
    expect(press("W", { code: "Comma" })).toBeNull();
    // A Russian keyboard has no Latin letter there.
    expect(press("Ю", { code: "Period" })).toBe(1);
    // Ctrl+Shift+9 on a German keyboard.
    expect(press(")", { code: "Digit9" })).toBeNull();
  });

  it("leaves the app zoom and other keys alone", () => {
    expect(press(">", { shiftKey: false })).toBeNull();
    expect(press("+", { ctrlKey: false, metaKey: false })).toBeNull();
    expect(press(">", { altKey: true })).toBeNull();
    expect(press(">", { ctrlKey: false, metaKey: false })).toBeNull();
    expect(press("=", { code: "Equal" })).toBeNull();
    expect(press("s", { code: "KeyS" })).toBeNull();
  });
});
