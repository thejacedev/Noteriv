import { describe, expect, it } from "vitest";
import { MiddleClickPasteGuard, WINDOW_MS } from "../middle-click-paste";

/** A stand-in for a note or field: it holds the things listed. */
const place = (...inside: unknown[]) => ({ contains: (other: unknown) => inside.includes(other) });

const tab = { name: "a tab" };
const line = { name: "a line of the note" };
const note = place(line);

describe("MiddleClickPasteGuard", () => {
  it("cancels the paste of a middle click on a tab into the note with the cursor", () => {
    const guard = new MiddleClickPasteGuard();
    guard.mouseUp(1, tab, 1000);
    expect(guard.cancels(note, 1001)).toBe(true);
  });

  it("lets a middle click in the note paste there", () => {
    const guard = new MiddleClickPasteGuard();
    guard.mouseUp(1, line, 1000);
    expect(guard.cancels(note, 1001)).toBe(false);
  });

  it("cancels it when the cursor is in no place to type", () => {
    const guard = new MiddleClickPasteGuard();
    guard.mouseUp(1, tab, 1000);
    expect(guard.cancels(null, 1001)).toBe(true);
  });

  it("leaves Ctrl+V alone, also right after a middle click", () => {
    const guard = new MiddleClickPasteGuard();
    guard.mouseUp(1, tab, 1000);
    guard.keyDown();
    expect(guard.cancels(note, 1050)).toBe(false);
  });

  it("leaves a paste alone after a left or right click", () => {
    const guard = new MiddleClickPasteGuard();
    guard.mouseUp(0, tab, 1000);
    expect(guard.cancels(note, 1001)).toBe(false);
    guard.mouseUp(2, tab, 1000);
    expect(guard.cancels(note, 1001)).toBe(false);
  });

  it("leaves a paste alone that comes long after the click", () => {
    const guard = new MiddleClickPasteGuard();
    guard.mouseUp(1, tab, 1000);
    expect(guard.cancels(note, 1000 + WINDOW_MS + 1)).toBe(false);
  });

  it("cancels one paste per click", () => {
    const guard = new MiddleClickPasteGuard();
    guard.mouseUp(1, tab, 1000);
    expect(guard.cancels(note, 1001)).toBe(true);
    expect(guard.cancels(note, 1002)).toBe(false);
  });
});
