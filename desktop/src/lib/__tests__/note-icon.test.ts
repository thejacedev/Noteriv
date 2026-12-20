import { describe, expect, it } from "vitest";
import { noteIcon, noteIconMap } from "../note-icon";
import { titleKey } from "../note-titles";

describe("noteIcon", () => {
  it("is the emoji in the property", () => {
    expect(noteIcon("🐥")).toBe("🐥");
    expect(noteIcon("  📁 ")).toBe("📁");
    expect(noteIcon("❤️")).toBe("❤️");
    expect(noteIcon("⭐")).toBe("⭐");
  });

  it("keeps an emoji of several parts whole", () => {
    expect(noteIcon("🇩🇪")).toBe("🇩🇪");
    expect(noteIcon("🏴󠁧󠁢󠁳󠁣󠁴󠁿")).toBe("🏴󠁧󠁢󠁳󠁣󠁴󠁿");
    expect(noteIcon("1️⃣")).toBe("1️⃣");
    expect(noteIcon("👍🏽")).toBe("👍🏽");
    expect(noteIcon("👩‍💻")).toBe("👩‍💻");
    expect(noteIcon("🧑🏽‍🚀")).toBe("🧑🏽‍🚀");
    expect(noteIcon("🏳️‍🌈")).toBe("🏳️‍🌈");
    expect(noteIcon("👨‍👩‍👧‍👦")).toBe("👨‍👩‍👧‍👦");
  });

  it("is the first emoji when there are more, or words after it", () => {
    expect(noteIcon("🐥🐣")).toBe("🐥");
    expect(noteIcon("🇩🇪🇫🇷")).toBe("🇩🇪");
    expect(noteIcon("🐥 chick")).toBe("🐥");
  });

  it("is nothing for the name of a drawn icon, a number or a picture's address", () => {
    expect(noteIcon("LiHome")).toBeNull();
    expect(noteIcon("lucide-home")).toBeNull();
    expect(noteIcon("1")).toBeNull();
    expect(noteIcon("#")).toBeNull();
    expect(noteIcon(1)).toBeNull();
    expect(noteIcon("https://example.com/🐥.png")).toBeNull();
    expect(noteIcon("")).toBeNull();
    expect(noteIcon(null)).toBeNull();
    expect(noteIcon(undefined)).toBeNull();
    expect(noteIcon(["🐥"])).toBeNull();
    // Half a flag is a letter in a box.
    expect(noteIcon("🇩")).toBeNull();
  });
});

describe("noteIconMap", () => {
  it("finds a note by its path whichever slashes it is written with", () => {
    const icons = noteIconMap([
      { filePath: "C:\\Notes\\Bird.md", properties: { icon: "🐥" } },
      { filePath: "/home/me/Plain.md", properties: { icon: "LiHome" } },
      { filePath: "/home/me/None.md", properties: {} },
    ]);
    expect(icons.get(titleKey("C:/Notes/Bird.md"))).toBe("🐥");
    expect(icons.size).toBe(1);
  });
});
