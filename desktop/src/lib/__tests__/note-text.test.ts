import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// There is no page in these tests, and the sanitizer needs one.
vi.mock("../sanitize-html", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sanitize-html")>()),
  sanitizeHtml: (html: string) => html,
}));

let noteHtml: typeof import("@/components/markdown/note-text").noteHtml;
let loadLinkIndex: typeof import("@/lib/vault-links").loadLinkIndex;

const vault = "/home/me/Vault";
const notes = ["Welcome.md", "Projects/Plan.md", "Projects/Other.md"];
const files = [...notes, "pictures/top.png", "Projects/beside.png", "Projects/clip.mp4"];

beforeAll(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("document", { addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] });
  vi.stubGlobal("window", {
    addEventListener: () => {},
    electronAPI: {
      listAllFiles: async () => notes.map((relativePath) => ({ relativePath })),
      listVaultFiles: async () => files,
    },
  });
  ({ noteHtml } = await import("@/components/markdown/note-text"));
  ({ loadLinkIndex } = await import("@/lib/vault-links"));
});

beforeEach(async () => {
  await loadLinkIndex(vault, 0);
});

const drawn = (markdown: string, note = `${vault}/Projects/Plan.md`) => noteHtml(markdown, vault, note);
const picture = (markdown: string, note?: string) => drawn(markdown, note).match(/data-local-src="([^"]*)"/)?.[1];

describe("a note drawn outside an editor", () => {
  it("finds a picture from the folder of the note", () => {
    expect(picture("![a](beside.png)")).toBe(`${vault}/Projects/beside.png`);
    expect(picture("![a](../pictures/top.png)")).toBe(`${vault}/pictures/top.png`);
    expect(picture("![a](pictures/top.png)")).toBe(`${vault}/pictures/top.png`);
  });

  it("finds the pictures of a note outside the vault beside it", () => {
    expect(picture("![a](beside.png)", "/home/me/Desktop/Loose.md")).toBe("/home/me/Desktop/beside.png");
  });

  it("leaves a picture on the web where it is", () => {
    const html = drawn("![a](https://example.com/a.png)");
    expect(html).toContain('src="https://example.com/a.png"');
    expect(html).not.toContain("data-local-src");
  });

  it("gives every link to the app to open", () => {
    const html = drawn("[web](https://example.com/?a=1&b=2) [other](Other.md#Part) [[Welcome|home]]");
    expect(html).toContain('<a href="https://example.com/?a=1&amp;b=2" class="md-link">web</a>');
    expect(html).toContain('<a class="md-link" data-vault-link="Other.md#Part">other</a>');
    expect(html).toContain('<span class="md-wikilink" data-target="Welcome">home</span>');
  });

  it("draws the boxes of tasks, which the sanitizer would take out", () => {
    const html = drawn("- [ ] Milk\n- [x] **Coffee**\n- Tea");
    expect(html).toContain('<li class="task-item"><span class="task-box"></span> Milk</li>');
    expect(html).toContain('<li class="task-item"><span class="task-box checked">\u2713</span> <strong>Coffee</strong></li>');
    expect(html).toContain("<li>Tea</li>");
    expect(html).not.toContain("<input");
  });
});
