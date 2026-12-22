import { describe, expect, it } from "vitest";
import { shownMenuItems, type ContextMenuItem } from "../menu-items";

const row = (label: string, items?: ContextMenuItem[]): ContextMenuItem => ({ label, items, onClick: () => {} });
const line: ContextMenuItem = { label: "", separator: true, onClick: () => {} };
const labels = (items: ContextMenuItem[]) => items.map((item) => (item.separator ? "-" : item.label));

describe("shownMenuItems", () => {
  it("shows nothing when there is nothing but lines (issue 120)", () => {
    expect(shownMenuItems([])).toEqual([]);
    expect(shownMenuItems([line, line])).toEqual([]);
  });

  it("drops a line at either end and one after another", () => {
    expect(labels(shownMenuItems([line, row("A"), line, line, row("B"), line]))).toEqual(["A", "-", "B"]);
  });

  it("drops a submenu with nothing in it, and the line it leaves over", () => {
    expect(labels(shownMenuItems([row("A"), line, row("Open", []), line, row("B")]))).toEqual(["A", "-", "B"]);
    expect(labels(shownMenuItems([row("A"), line, row("Open", [line])]))).toEqual(["A"]);
  });

  it("tidies the rows inside a submenu", () => {
    const [open] = shownMenuItems([row("Open", [line, row("Here"), line])]);
    expect(labels(open.items!)).toEqual(["Here"]);
  });
});
