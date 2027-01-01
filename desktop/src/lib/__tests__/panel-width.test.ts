import { describe, expect, it } from "vitest";
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, clampPanelWidth, savedPanelWidth } from "../panel-width";

describe("clampPanelWidth", () => {
  it("keeps a panel between the smallest and largest width", () => {
    expect(clampPanelWidth(320, 260)).toBe(320);
    expect(clampPanelWidth(10, 260)).toBe(PANEL_MIN_WIDTH);
    expect(clampPanelWidth(9999, 260)).toBe(PANEL_MAX_WIDTH);
    expect(clampPanelWidth(Number.NaN, 260)).toBe(260);
  });
});

describe("savedPanelWidth", () => {
  it("reads a saved width and falls back for nothing or rubbish", () => {
    expect(savedPanelWidth("340", 260)).toBe(340);
    expect(savedPanelWidth("9000", 260)).toBe(PANEL_MAX_WIDTH);
    expect(savedPanelWidth(null, 260)).toBe(260);
    expect(savedPanelWidth("", 260)).toBe(260);
    expect(savedPanelWidth("wide", 260)).toBe(260);
  });
});
