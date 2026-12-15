import { describe, expect, it } from "vitest";
import { MEDIA_ELEMENT, markdownToHTML, mediaElement, mediaForPrint, wikiLinksForExport } from "../markdown-to-html";

describe("wikiLinksForExport", () => {
  it("shows a link as its text", () => {
    expect(wikiLinksForExport("<p>See [[Projects/Alpha]] and [[Plan|the plan]].</p>")).toBe(
      '<p>See <span class="wikilink">Alpha</span> and <span class="wikilink">the plan</span>.</p>'
    );
    expect(wikiLinksForExport("[[Alpha.md#Goals]] [[#Here]] [[Alpha#^block]]")).toBe(
      '<span class="wikilink">Alpha › Goals</span> <span class="wikilink">Here</span> <span class="wikilink">Alpha › block</span>'
    );
  });

  it("shows an embedded picture as a picture, and another embedded file by name", () => {
    expect(wikiLinksForExport("![[attachments/photo one.png|320]]")).toBe(
      '<img src="attachments/photo one.png" alt="photo one.png">'
    );
    expect(wikiLinksForExport("![[paper.pdf]] ![[Note]]")).toBe(
      '<span class="wikilink">paper.pdf</span> <span class="wikilink">Note</span>'
    );
  });

  it("leaves code as written", () => {
    const html = "<p>[[A]]</p><pre><code>[[B]]</code></pre><p><code>![[c.png]]</code> [[D]]</p>";
    expect(wikiLinksForExport(html)).toBe(
      '<p><span class="wikilink">A</span></p><pre><code>[[B]]</code></pre><p><code>![[c.png]]</code> <span class="wikilink">D</span></p>'
    );
  });

  it("is what an export of a note with wiki links reads like", () => {
    const html = wikiLinksForExport(markdownToHTML("A note about [[Alpha|the first project]].\n\n![[sketch.png]]\n"));
    expect(html).toContain('<span class="wikilink">the first project</span>');
    expect(html).toContain('<img src="sketch.png" alt="sketch.png">');
    expect(html).not.toContain("[[");
  });
});

describe("sound and video", () => {
  const players = (html: string) => Array.from(html.matchAll(MEDIA_ELEMENT), (match) => match.slice(1, 4));

  it("draws a player for a video written the way a picture is", () => {
    const html = markdownToHTML("![A walk](clips/walk.mp4)\n");
    expect(html).toContain('<video controls preload="metadata" src="clips/walk.mp4" title="A walk"></video>');
    expect(html).not.toContain("<img");
  });

  it("does the same for sound, for a web address and whatever the case of the extension", () => {
    expect(players(markdownToHTML("![](song.MP3)\n\n![](https://example.com/talk.webm?t=10#start)\n"))).toEqual([
      ["audio", "song.MP3", ""],
      ["video", "https://example.com/talk.webm?t=10#start", ""],
    ]);
  });

  it("leaves a picture a picture", () => {
    const html = markdownToHTML("![Cat](cat.png) ![](mp4.png) ![](clip.mp4.png)\n");
    expect(html.match(/<img /g)).toHaveLength(3);
    expect(players(html)).toEqual([]);
    expect(mediaElement("cat.png", "Cat")).toBeNull();
    expect(mediaElement("notes.txt", "")).toBeNull();
  });

  it("turns an embedded recording or video into a player in an export", () => {
    expect(players(wikiLinksForExport("<p>![[Clips/Sea view.mp4]] ![[memo.m4a|My memo]]</p>"))).toEqual([
      ["video", "Clips/Sea view.mp4", "Sea view.mp4"],
      ["audio", "memo.m4a", "memo.m4a"],
    ]);
  });

  it("names the file on paper, where nothing plays", () => {
    const html = mediaForPrint(wikiLinksForExport(markdownToHTML("Before ![A walk](clips/walk.mp4) and ![](clips/song.mp3?x=1)\n\n![[memo.m4a]]\n")));
    expect(html).not.toMatch(/<video|<audio/);
    expect(html).toContain('Before <span class="wikilink">A walk</span> and <span class="wikilink">song.mp3</span>');
    expect(html).toContain('<span class="wikilink">memo.m4a</span>');
    // Twice in a row finds them again: the pattern keeps no place from the last time.
    expect(mediaForPrint(markdownToHTML("![](a.mp4)\n"))).toContain('<span class="wikilink">a.mp4</span>');
  });

  it("keeps a quote in the name from ending the player's markup", () => {
    const html = wikiLinksForExport('<p>![[a"b.mp4]]</p>');
    expect(players(html)).toHaveLength(1);
    expect(html).not.toContain('a"b');
  });
});

describe("lists in an export", () => {
  const html = (...lines: string[]) => markdownToHTML(lines.join("\n"));

  it("writes a flat list as before", () => {
    expect(html("- a", "- b")).toBe("<ul>\n<li>a</li>\n<li>b</li>\n</ul>");
    expect(html("1. a", "2. b")).toBe("<ol>\n<li>a</li>\n<li>b</li>\n</ol>");
    expect(html("- [ ] open", "- [x] done")).toBe(
      '<ul>\n<li><input type="checkbox"  disabled> open</li>\n<li><input type="checkbox" checked disabled> done</li>\n</ul>'
    );
  });

  it("nests a list that is indented with a tab, with four spaces or with two", () => {
    const nested = "<ul>\n<li>top\n<ul>\n<li>sub</li>\n</ul>\n</li>\n<li>next</li>\n</ul>";
    expect(html("- top", "\t- sub", "- next")).toBe(nested);
    expect(html("- top", "    - sub", "- next")).toBe(nested);
    expect(html("- top", "  - sub", "- next")).toBe(nested);
  });

  it("nests subtasks under their task", () => {
    expect(html("- [ ] top task", "\t- [ ] subtask", "\t- [x] done subtask", "\t\t- [ ] third level", "- [ ] another task")).toBe(
      [
        "<ul>",
        '<li><input type="checkbox"  disabled> top task',
        "<ul>",
        '<li><input type="checkbox"  disabled> subtask</li>',
        '<li><input type="checkbox" checked disabled> done subtask',
        "<ul>",
        '<li><input type="checkbox"  disabled> third level</li>',
        "</ul>",
        "</li>",
        "</ul>",
        "</li>",
        '<li><input type="checkbox"  disabled> another task</li>',
        "</ul>",
      ].join("\n")
    );
  });

  it("nests numbers in bullets and bullets in numbers", () => {
    expect(html("1. one", "   - inside", "2. two")).toBe("<ol>\n<li>one\n<ul>\n<li>inside</li>\n</ul>\n</li>\n<li>two</li>\n</ol>");
    expect(html("- one", "  1. inside", "- two")).toBe("<ul>\n<li>one\n<ol>\n<li>inside</li>\n</ol>\n</li>\n<li>two</li>\n</ul>");
    // Two spaces under a number: what Tab typed up to 3.0.8.
    expect(html("1. one", "  1. inside")).toBe("<ol>\n<li>one\n<ol>\n<li>inside</li>\n</ol>\n</li>\n</ol>");
  });

  it("starts a new list where bullets follow numbers at the same depth", () => {
    expect(html("- a", "1. b")).toBe("<ul>\n<li>a</li>\n</ul>\n<ol>\n<li>b</li>\n</ol>");
    expect(html("- top", "\t- a", "\t1. b")).toBe("<ul>\n<li>top\n<ul>\n<li>a</li>\n</ul>\n<ol>\n<li>b</li>\n</ol>\n</li>\n</ul>");
  });

  it("comes back out by as many levels as the indent drops", () => {
    expect(html("- a", "\t- b", "\t\t- c", "- d")).toBe(
      "<ul>\n<li>a\n<ul>\n<li>b\n<ul>\n<li>c</li>\n</ul>\n</li>\n</ul>\n</li>\n<li>d</li>\n</ul>"
    );
    expect(html("- a", "\t- b", "\t\t- c", "\t- d")).toBe(
      "<ul>\n<li>a\n<ul>\n<li>b\n<ul>\n<li>c</li>\n</ul>\n</li>\n<li>d</li>\n</ul>\n</li>\n</ul>"
    );
  });

  it("keeps a list whose first line is indented, and a line a column off, in one list", () => {
    expect(html("  - a", "- b")).toBe("<ul>\n<li>a</li>\n<li>b</li>\n</ul>");
    expect(html("- a", " - b")).toBe("<ul>\n<li>a</li>\n<li>b</li>\n</ul>");
  });

  it("writes a heading that is a list item as a heading, without its #s", () => {
    expect(html("- #### Header _with italics_")).toBe("<ul>\n<li><h4>Header <em>with italics</em></h4></li>\n</ul>");
    expect(html("1. # Top")).toBe("<ol>\n<li><h1>Top</h1></li>\n</ol>");
  });

  it("still reads a box with no space behind it as a task", () => {
    expect(html("- [x]done")).toBe('<ul>\n<li><input type="checkbox" checked disabled> done</li>\n</ul>');
    expect(html("- [ ]")).toBe('<ul>\n<li><input type="checkbox"  disabled> </li>\n</ul>');
  });

  // Up to 3.0.8 these never returned: the line was taken for a list, read as
  // no item, and the same line was tried again for ever. An embedded note, a
  // card on a canvas, a published page and a PDF all go through here.
  it("gets past an item with nothing in it", () => {
    expect(html("- a", "- ", "- b")).toBe("<ul>\n<li>a</li>\n<li></li>\n<li>b</li>\n</ul>");
    expect(html("- ")).toBe("<ul>\n<li></li>\n</ul>");
    expect(html("1. ")).toBe("<ol>\n<li></li>\n</ol>");
    expect(html("1. a", "2. ", "text")).toBe("<ol>\n<li>a</li>\n<li></li>\n</ol>\n<p>text</p>");
    expect(html("\t- ", "\t* \t")).toBe("<ul>\n<li></li>\n<li></li>\n</ul>");
  });

  it("ends a list at an empty line and at a line that is not a list", () => {
    expect(html("- a", "", "- b")).toBe("<ul>\n<li>a</li>\n</ul>\n<ul>\n<li>b</li>\n</ul>");
    expect(html("- a", "text")).toBe("<ul>\n<li>a</li>\n</ul>\n<p>text</p>");
    expect(html("- a", "-", "- b")).toBe("<ul>\n<li>a</li>\n</ul>\n<p>-</p>\n<ul>\n<li>b</li>\n</ul>");
  });
});

// Up to 3.0.8 a line that was only the start of a block was looked at again
// for ever: "## " or "- " with nothing behind it. A note with such a line
// froze the window wherever it was turned into a page.
describe("a block with nothing in it", () => {
  it("is an empty heading, and the lines after it are still read", () => {
    expect(markdownToHTML("## ")).toBe("<h2></h2>");
    expect(markdownToHTML("# \ntext")).toBe("<h1></h1>\n<p>text</p>");
    expect(markdownToHTML("###### \t")).toBe("<h6></h6>");
    expect(markdownToHTML("Title\n\n## \n\n- a")).toBe("<p>Title</p>\n<h2></h2>\n<ul>\n<li>a</li>\n</ul>");
  });

  it("leaves #s with no space behind them as text", () => {
    expect(markdownToHTML("##")).toBe("<p>##</p>");
    expect(markdownToHTML("#tag")).toBe("<p>#tag</p>");
  });

  it("returns for every line that starts like a block and holds nothing", () => {
    for (const line of ["# ", "## ", "- ", "* ", "+ ", "1. ", "10. ", "> ", ">", "```", "~~~", "---", "|", "| |", " - ", "\t1. ", "#\t", "-\t"]) {
      expect(typeof markdownToHTML(line), JSON.stringify(line)).toBe("string");
      expect(typeof markdownToHTML(`before\n${line}\nafter`), JSON.stringify(line)).toBe("string");
    }
  });
});
