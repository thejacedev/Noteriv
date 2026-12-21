import { describe, expect, it } from "vitest";
import { mergeSettings } from "../settings";

describe("the inline title setting (issue 114)", () => {
  it("shows the title for settings saved before there was a choice", () => {
    expect(mergeSettings({}).inlineTitle).toBe(true);
    expect(mergeSettings({ hideSingleTabBar: true }).inlineTitle).toBe(true);
  });

  it("keeps the title hidden once it was switched off", () => {
    expect(mergeSettings({ inlineTitle: false }).inlineTitle).toBe(false);
  });
});
