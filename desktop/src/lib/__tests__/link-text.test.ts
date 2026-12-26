import { beforeAll, describe, expect, it } from "vitest";
import { inlineReplacements } from "../../components/markdown/line-decorations";
import { parseDestination, percentDecode } from "../link-resolve";
import { linkAddress, linkDraft, linkFor, linkPattern, markdownLink, shownLinkText, type LinkDraft } from "../link-text";
import { markdownToHTML } from "../markdown-to-html";
import { registerTestRenderers } from "./markdown-test-renderers";

beforeAll(() => registerTestRenderers());

/** The one link the editor reads in a text: what it shows, and where it leads. */
function read(link: string) {
  const all = [...link.matchAll(linkPattern())];
  expect(all).toHaveLength(1);
  expect(all[0][0]).toBe(link);
  const { path, fragment } = parseDestination(all[0][2]);
  return { text: shownLinkText(all[0][1]), address: path + fragment };
}

describe("markdownLink", () => {
  it("writes the text and the address", () => {
    expect(markdownLink("Noteriv", "https://noteriv.com/")).toBe("[Noteriv](https://noteriv.com/)");
    expect(markdownLink("  a note ", " Plan.md ")).toBe("[a note](Plan.md)");
  });

  it("shows the address when no text was given, and writes nothing without an address", () => {
    expect(markdownLink("", "https://a.b/c")).toBe("[https://a.b/c](https://a.b/c)");
    expect(markdownLink("words", "   ")).toBeNull();
    expect(markdownLink("words", "<>")).toBeNull();
  });

  it("is read back as one link, whatever was typed", () => {
    const cases: [string, string, string][] = [
      ["a ] b", "https://a.b/", "https://a.b/"],
      ["[x] done", "https://a.b/", "https://a.b/"],
      ["see [[Note]]", "https://a.b/", "https://a.b/"],
      ["paper", "My paper (draft).pdf", "My paper (draft).pdf"],
      ["paper", "half (open.pdf", "half (open.pdf"],
      ["paper", "a) b (c.pdf", "a) b (c.pdf"],
      ["wiki", "https://en.wikipedia.org/wiki/A_(b)", "https://en.wikipedia.org/wiki/A_(b)"],
      ["deep", "https://a.b/((c))", "https://a.b/((c))"],
      ["quoted", 'a "b"', 'a "b"'],
      ["heading", "Plan.md#The end", "Plan.md#The end"],
      ["back\\slash", "https://a.b/", "https://a.b/"],
    ];
    for (const [text, typed, leadsTo] of cases) {
      const back = read(markdownLink(text, typed)!);
      expect(back.text).toBe(text);
      expect(percentDecode(back.address)).toBe(leadsTo);
    }
  });

  it("puts text of several lines on one", () => {
    expect(markdownLink("one\n  two", "https://a.b/")).toBe("[one two](https://a.b/)");
  });
});

describe("linkAddress", () => {
  it("completes a web name and a mail address, and leaves a file alone", () => {
    expect(linkAddress("www.example.de/a")).toBe("https://www.example.de/a");
    expect(linkAddress("example.com")).toBe("https://example.com");
    expect(linkAddress("docs.example.org/x?y=1#z")).toBe("https://docs.example.org/x?y=1#z");
    expect(linkAddress("someone@example.com")).toBe("mailto:someone@example.com");
    for (const file of ["Plan.md", "logo.ai", "Folder/example.com.md", "../a.pdf", "#Heading", "example.company", "script.sh"]) {
      expect(linkAddress(file)).toBe(file);
    }
    for (const whole of ["https://a.b/c", "mailto:a@b.com", "ftp://a.b", "obsidian://open?vault=x"]) {
      expect(linkAddress(whole)).toBe(whole);
    }
  });
});

describe("linkDraft", () => {
  const at = (line: string, from: number, to = from) => linkDraft(line, 100, 100 + from, 100 + to, line.slice(from, to));

  it("starts empty at the cursor, with the selected words, or with a selected address", () => {
    expect(at("a line", 2)).toMatchObject({ from: 102, to: 102, text: "", address: "", existing: false });
    expect(at("a line", 2, 6)).toMatchObject({ from: 102, to: 106, text: "line", address: "" });
    expect(at("see https://a.b/ now", 4, 16)).toMatchObject({ text: "", address: "https://a.b/" });
  });

  it("leaves the blanks and the line break around the selected words in the note", () => {
    expect(linkDraft("a line", 0, 1, 7, " line\n")).toMatchObject({ from: 2, to: 6, text: "line" });
    expect(linkDraft("one", 0, 0, 7, "one\ntwo")).toMatchObject({ from: 0, to: 7, text: "one two" });
    expect(linkDraft("a  b", 0, 1, 3, "  ")).toMatchObject({ from: 3, to: 3, text: "", address: "" });
  });

  it("takes up the link the cursor is in", () => {
    const line = "go [to \\[it\\]](https://a.b/c#d \"why\") now";
    const whole = line.slice(3, -4);
    expect(at(line, 8)).toEqual({
      from: 103,
      to: 103 + whole.length,
      text: "to [it]",
      address: "https://a.b/c#d",
      title: ' "why"',
      existing: true,
    });
    // Beside the link is not in it, and a picture is not a link.
    expect(at(line, 3).existing).toBe(false);
    expect(at(line, 3 + whole.length).existing).toBe(false);
    expect(at("![pic](a.png)", 4).existing).toBe(false);
  });
});

describe("linkFor", () => {
  const change = (line: string, pos: number, edit: Partial<Pick<LinkDraft, "text" | "address">> = {}) => {
    const draft = linkDraft(line, 0, pos, pos, "");
    return linkFor(draft, edit.text ?? draft.text, edit.address ?? draft.address, line);
  };

  it("gives a link back as it was when nothing was changed", () => {
    for (const link of ["[a](https://a.b/c)", '[a](Plan.md "why")', "[a \\[b\\]](x%20y.md#z)", "[a](#Heading)"]) {
      expect(change(link, 2)).toBe(link);
    }
  });

  it("changes only what was changed", () => {
    expect(change('[a](Plan.md "why")', 2, { text: "b" })).toBe('[b](Plan.md "why")');
    expect(change('[a](Plan.md "why")', 2, { address: "Other.md" })).toBe('[a](Other.md "why")');
    expect(change("[a](<my file.md>)", 2, { text: "b" })).toBe("[b](my%20file.md)");
  });

  it("keeps a bar from ending the cell it is in", () => {
    const line = "| cell |";
    const draft = linkDraft(line, 0, 2, 6, "cell");
    expect(linkFor(draft, "a|b", "https://a.b/?x|y", line)).toBe("[a\\|b](https://a.b/?x%7Cy)");
  });
});

describe("a bracket in a link's text", () => {
  it("is shown without its backslash, in the app and outside it", () => {
    const [piece] = inlineReplacements("[a \\] b](https://a.b/)", 0, { notePath: "" });
    expect(piece.html).toBe('<a href="https://a.b/" class="md-link">a ] b</a>');
    expect(markdownToHTML("[a \\] b](https://a.b/)")).toBe('<p><a href="https://a.b/">a ] b</a></p>');
  });

  it("is looked for without running away on a long text", () => {
    const start = performance.now();
    expect([..."[".concat("\\[a\\\\".repeat(5000)).matchAll(linkPattern())]).toHaveLength(0);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
