import { describe, expect, it } from "vitest";
import { stepZoom, usableZoom, zoomKeyDirection } from "../interface-zoom";

describe("stepZoom", () => {
  it("goes up and down by the steps a browser uses", () => {
    expect(stepZoom(100, 1)).toBe(110);
    expect(stepZoom(110, 1)).toBe(125);
    expect(stepZoom(100, -1)).toBe(90);
    expect(stepZoom(67, -1)).toBe(50);
  });

  it("stops at the ends", () => {
    expect(stepZoom(300, 1)).toBe(300);
    expect(stepZoom(50, -1)).toBe(50);
  });

  it("steps from a level between two steps to the next one", () => {
    expect(stepZoom(130, 1)).toBe(150);
    expect(stepZoom(130, -1)).toBe(125);
  });
});

describe("usableZoom", () => {
  it("is 100 when nothing or something odd was saved", () => {
    expect(usableZoom(undefined)).toBe(100);
    expect(usableZoom("150")).toBe(100);
    expect(usableZoom(Number.NaN)).toBe(100);
  });

  it("keeps a saved level inside the range", () => {
    expect(usableZoom(125)).toBe(125);
    expect(usableZoom(10)).toBe(50);
    expect(usableZoom(1000)).toBe(300);
  });
});

describe("zoomKeyDirection", () => {
  const press = (key: string, more: Partial<KeyboardEvent> = {}) =>
    zoomKeyDirection({ ctrlKey: true, metaKey: false, altKey: false, key, code: "", ...more });

  it("reads Ctrl+=, Ctrl++, Ctrl+- and Ctrl+0", () => {
    expect(press("=")).toBe(1);
    expect(press("+")).toBe(1);
    expect(press("-")).toBe(-1);
    expect(press("0")).toBe(0);
  });

  it("reads the numpad and Cmd on macOS", () => {
    expect(press("+", { code: "NumpadAdd" })).toBe(1);
    expect(press("-", { code: "NumpadSubtract" })).toBe(-1);
    expect(press("Insert", { code: "Numpad0" })).toBe(0);
    expect(press("=", { ctrlKey: false, metaKey: true })).toBe(1);
  });

  it("leaves other keys alone", () => {
    expect(press("=", { ctrlKey: false })).toBeNull();
    expect(press("=", { altKey: true })).toBeNull();
    expect(press("1")).toBeNull();
    expect(press("s")).toBeNull();
  });
});
