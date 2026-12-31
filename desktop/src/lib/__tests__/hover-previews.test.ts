import { describe, expect, it } from "vitest";
import { folderLine, previewKind, previewPosition, whenChanged } from "../hover-previews";
import { mergeSettings } from "../settings";

describe("the setting", () => {
  it("is off until it is turned on", () => {
    expect(mergeSettings({}).hoverPreviews).toBe(false);
  });
});

describe("previewKind", () => {
  it("is for notes and pictures", () => {
    expect(["/v/a.md", "/v/B.MARKDOWN", "/v/p.png", "/v/a.pdf", "/v/a.canvas", "/v/a"].map(previewKind)).toEqual(["note", "note", "image", null, null, null]);
  });
});

describe("folderLine", () => {
  const vault = { path: "/home/me/Notes", name: "Personal" };
  it("starts with the vault's own name", () => {
    expect(folderLine("/home/me/Notes/a.md", vault)).toBe("Personal");
    expect(folderLine("/home/me/Notes/Daily/2026/a.md", vault)).toBe("Personal / Daily / 2026");
    expect(folderLine("C:\\Notes\\Daily\\a.md", { path: "C:\\Notes", name: "Work" })).toBe("Work / Daily");
  });
  it("is the folder's name for a file from elsewhere", () => {
    expect(folderLine("/home/me/Notes 2/a.md", vault)).toBe("Notes 2");
    expect(folderLine("/tmp/a.md", null)).toBe("tmp");
  });
});

describe("whenChanged", () => {
  const now = new Date(2026, 11, 31, 14, 30).getTime();
  const at = (...date: [number, number, number, number, number]) => whenChanged(new Date(...date).getTime(), now, "en-US");
  it("says how long ago, then the day, then the date", () => {
    expect(at(2026, 11, 31, 14, 30)).toBe("just now");
    expect(at(2026, 11, 31, 14, 23)).toBe("7 min ago");
    expect(at(2026, 11, 31, 13, 20)).toBe("1 hour ago");
    expect(at(2026, 11, 31, 0, 5)).toBe("14 hours ago");
    expect(at(2026, 11, 30, 23, 50)).toBe("yesterday");
    expect(at(2026, 11, 25, 9, 0)).toBe("6 days ago");
    expect(at(2026, 11, 24, 9, 0)).toBe("Dec 24, 2026");
  });
  it("has minutes over midnight too, and nothing in the future", () => {
    const early = new Date(2026, 11, 31, 0, 10).getTime();
    expect(whenChanged(new Date(2026, 11, 30, 23, 50).getTime(), early)).toBe("20 min ago");
    expect(whenChanged(now + 5000, now)).toBe("just now");
  });
});

describe("previewPosition", () => {
  const size = { width: 300, height: 200 };
  const window = { width: 1000, height: 600 };
  it("is right of a row, and left of it without room there", () => {
    expect(previewPosition({ left: 0, right: 250, top: 100, bottom: 130 }, "right", size, window)).toEqual({ left: 258, top: 92 });
    expect(previewPosition({ left: 750, right: 1000, top: 100, bottom: 130 }, "right", size, window)).toEqual({ left: 442, top: 92 });
  });
  it("is below a tab", () => {
    expect(previewPosition({ left: 300, right: 420, top: 40, bottom: 70 }, "below", size, window)).toEqual({ left: 300, top: 78 });
  });
  it("stays in the window", () => {
    expect(previewPosition({ left: 0, right: 250, top: 580, bottom: 600 }, "right", size, window).top).toBe(392);
    expect(previewPosition({ left: 900, right: 990, top: 40, bottom: 70 }, "below", size, window).left).toBe(692);
  });
});
