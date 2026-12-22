import { describe, expect, it } from "vitest";
import { isHtmlFile, linkNumber, pageFile, pageLink } from "../html-page";

describe("HTML files", () => {
  it("knows them by their ending", () => {
    expect(["a.html", "a.HTM", "/v/b.htm"].map(isHtmlFile)).toEqual([true, true, true]);
    expect(["a.md", "html", "a.html.md", "a.xhtml"].map(isHtmlFile)).toEqual([false, false, false, false]);
  });

  it("finds a file from the page's own folder, or from the top of the vault", () => {
    expect(pageFile("pic.png", "web/page.html")).toBe("web/pic.png");
    expect(pageFile("../pic%201.png?v=2#x", "web/page.html")).toBe("pic 1.png");
    expect(pageFile("/img/pic.png", "web/page.html")).toBe("img/pic.png");
  });

  it("never leaves the vault, and takes no other address for a file", () => {
    for (const address of ["../../secret.png", "", "  ", "#x", "https://a.b/c.png", "//a.b/c.png", "data:image/png;base64,AA", "file:///etc/passwd", "javascript:alert(1)", "C:\\x.png"]) {
      expect(pageFile(address, "web/page.html")).toBeNull();
    }
  });

  it("knows where a link leads", () => {
    expect(pageLink("https://noteriv.com/a?b#c", "p.html")).toEqual({ kind: "web", url: "https://noteriv.com/a?b#c" });
    expect(pageLink("//noteriv.com", "p.html")).toEqual({ kind: "web", url: "https://noteriv.com" });
    expect(pageLink("mailto:a@b.c", "p.html")).toEqual({ kind: "web", url: "mailto:a@b.c" });
    expect(pageLink("Other note.md#part", "web/p.html")).toEqual({ kind: "file", path: "web/Other note.md" });
    expect(pageLink(" javascript:alert(1)", "p.html")).toBeNull();
    expect(pageLink("vbscript:x", "p.html")).toBeNull();
  });

  it("reads the number of a clicked link", () => {
    expect(linkNumber("#noteriv-link-0")).toBe(0);
    expect(linkNumber("#noteriv-link-12")).toBe(12);
    expect(["", "#", "#top", "#noteriv-link-x", "#noteriv-link--1"].map(linkNumber)).toEqual([null, null, null, null, null]);
  });
});
