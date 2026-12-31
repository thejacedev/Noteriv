import { describe, expect, it } from "vitest";
import { mergeSettings, propertiesAboveNote, type AppSettings } from "../settings";

describe("hiding properties in notes (issue 137)", () => {
  it("is automatic for settings saved before there was a choice", () => {
    expect(mergeSettings({}).hideProperties).toBe("auto");
    expect(mergeSettings({ inlineTitle: false }).hideProperties).toBe("auto");
  });

  it("keeps the choice that was made, and takes anything else as automatic", () => {
    expect(mergeSettings({ hideProperties: "always" }).hideProperties).toBe("always");
    expect(mergeSettings({ hideProperties: "never" }).hideProperties).toBe("never");
    expect(mergeSettings({ hideProperties: "sometimes" as AppSettings["hideProperties"] }).hideProperties).toBe("auto");
  });

  it("shows them above the note unless the panel does, always or never", () => {
    expect(propertiesAboveNote("auto", false)).toBe(true);
    expect(propertiesAboveNote("auto", true)).toBe(false);
    expect(propertiesAboveNote("always", false)).toBe(false);
    expect(propertiesAboveNote("always", true)).toBe(false);
    expect(propertiesAboveNote("never", false)).toBe(true);
    expect(propertiesAboveNote("never", true)).toBe(true);
  });
});
