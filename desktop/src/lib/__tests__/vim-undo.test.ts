import { describe, expect, it } from "vitest";
import { InsertVisits } from "../vim-undo";

describe("what one u takes back in Vim mode (issue 146)", () => {
  it("is a visit to Insert mode with the command that began it", () => {
    const visits = new InsertVisits();
    visits.changed(3, 4); // cw takes the word away
    visits.entered(4);
    visits.commandOver();
    visits.changed(4, 5);
    visits.changed(5, 5); // typed on quickly: the same step
    visits.changed(5, 6);
    visits.left(6);
    expect(visits.undoSteps(6)).toBe(3);
    expect(visits.redoSteps(3)).toBe(3);
    expect(visits.undoSteps(3)).toBe(1);
  });

  it("is one step after a command that inserts nothing", () => {
    const visits = new InsertVisits();
    visits.changed(0, 1);
    visits.commandOver();
    visits.entered(1);
    visits.left(1);
    expect(visits.undoSteps(1)).toBe(1);
  });

  it("does not count a change made before the visit", () => {
    const visits = new InsertVisits();
    visits.changed(0, 1); // dd
    visits.commandOver();
    visits.entered(1); // i
    visits.changed(1, 2);
    visits.changed(2, 3);
    visits.left(3);
    expect(visits.undoSteps(3)).toBe(2);
    expect(visits.undoSteps(1)).toBe(1);
  });

  it("starts again where the cursor was moved by hand", () => {
    const visits = new InsertVisits();
    visits.entered(0);
    visits.changed(0, 1);
    visits.changed(1, 2);
    visits.moved(2);
    visits.changed(2, 3);
    visits.changed(3, 4);
    visits.left(4);
    expect(visits.undoSteps(4)).toBe(2);
    expect(visits.undoSteps(2)).toBe(2);
    visits.moved(4);
    expect(visits.undoSteps(4)).toBe(2);
  });

  it("forgets what can no longer be redone", () => {
    const visits = new InsertVisits();
    visits.entered(0);
    visits.changed(0, 1);
    visits.changed(1, 2);
    visits.left(2);
    visits.changed(0, 1); // after it was undone
    expect(visits.redoSteps(0)).toBe(1);
    expect(visits.undoSteps(2)).toBe(1);
  });

  it("keeps count when a full history loses its oldest steps", () => {
    const visits = new InsertVisits();
    visits.entered(2);
    visits.changed(2, 3);
    visits.changed(3, 4);
    visits.left(4);
    visits.commandOver();
    visits.entered(118);
    visits.changed(118, 119);
    visits.changed(119, 120);
    visits.changed(120, 102); // 121 steps, of which 19 are dropped
    visits.left(102);
    expect(visits.undoSteps(102)).toBe(3);
    expect(visits.redoSteps(99)).toBe(3);
  });
});
