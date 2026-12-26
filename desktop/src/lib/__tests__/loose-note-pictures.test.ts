import { beforeAll, describe, expect, it, vi } from "vitest";

// The module polls for pictures to load as soon as it is imported.
let vaultImagePath: typeof import("@/components/markdown/renderers/images").vaultImagePath;
let embedRenderer: typeof import("@/components/markdown/renderers/embeds").embedRenderer;
let vault: string | null = null;
vi.mock("@/styles/bases.css", () => ({}));
beforeAll(async () => {
  vi.useFakeTimers();
  const app = { getAttribute: () => vault };
  vi.stubGlobal("document", { addEventListener() {}, querySelectorAll: () => [], querySelector: () => (vault ? app : null), body: {} });
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} });
  ({ vaultImagePath } = await import("@/components/markdown/renderers/images"));
  ({ embedRenderer } = await import("@/components/markdown/renderers/embeds"));
});

describe("the pictures of a note from outside the vault", () => {
  it("are beside the note, not in the vault", () => {
    const at = (src: string, note = "/home/me/code/app/README.md", vault = "/home/me/Notes") => vaultImagePath(vault, note, src);
    expect(at("logo.png")).toBe("/home/me/code/app/logo.png");
    expect(at("./docs/a%20b.png")).toBe("/home/me/code/app/docs/a b.png");
    expect(at("../shared/x.png")).toBe("/home/me/code/shared/x.png");
    expect(at("/home/me/Notes/attachments/x.png")).toBe("/home/me/Notes/attachments/x.png");
    expect(at("logo.png", "C:\\Users\\me\\README.md", "C:\\Users\\me\\Notes")).toBe("C:/Users/me/logo.png");
    expect(at("https://example.com/x.png")).toBeNull();
  });

  it("are found with no vault open, too", () => {
    expect(vaultImagePath("", "/home/me/README.md", "logo.png")).toBe("/home/me/logo.png");
  });

  it("are found by an embed as well, and only for such a note", () => {
    vault = "/home/me/Notes";
    const html = (note: string, text: string) => embedRenderer.find(text, 0, { notePath: note } as never)[0]?.html ?? "";
    expect(html("/home/me/README.md", "![[img/logo.png]]")).toContain("/home/me/img/logo.png");
    expect(html("/home/me/README.md", "![[talk.mp3]]")).toContain("/home/me/talk.mp3");
    // A note is not read from outside the vault because another one names it.
    expect(html("/home/me/README.md", "![[Secrets]]")).not.toContain("/home/me");
    expect(html("/home/me/Notes/a.md", "![[img/logo.png]]")).not.toContain("/home/me/Notes/img");
    vault = null;
    expect(html("/home/me/README.md", "![[img/logo.png]]")).toContain("/home/me/img/logo.png");
  });

  it("stay in the vault for a note that is in it", () => {
    expect(vaultImagePath("/home/me/Notes", "/home/me/Notes/a/Plan.md", "attachments/x.png")).toBe("/home/me/Notes/attachments/x.png");
    expect(vaultImagePath("/home/me/Notes", null, "x.png")).toBe("/home/me/Notes/x.png");
  });
});
