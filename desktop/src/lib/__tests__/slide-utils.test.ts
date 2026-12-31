import { describe, expect, it, vi } from "vitest";

// The sanitizer needs a page; what is tested here is that the converter
// returns at all, and what it wrote.
vi.mock("../sanitize-html", () => ({ sanitizeHtml: (html: string) => html }));

import { parseSlides, slideToHTML } from "../slide-utils";

// Up to 3.0.8 a slide with an empty heading or an empty list item never came
// back from here: the line was looked at again for ever, and the window froze.
describe("slideToHTML", () => {
  it("returns for every line that starts like a block and holds nothing", () => {
    for (const line of ["# ", "## ", "- ", "* ", "+ ", "1. ", "10. ", "> ", ">", "```", "~~~", "|", "| |", " - ", "\t1. ", "#\t", "-\t"]) {
      expect(typeof slideToHTML(line), JSON.stringify(line)).toBe("string");
      expect(typeof slideToHTML(`before\n${line}\nafter`), JSON.stringify(line)).toBe("string");
    }
  });

  it("writes an empty heading and an empty item, and reads on", () => {
    expect(slideToHTML("## \ntext")).toBe("<h2></h2>\n<p>text</p>");
    expect(slideToHTML("- a\n- \n- b")).toBe("<ul><li>a</li>\n<li></li>\n<li>b</li></ul>");
    expect(slideToHTML("1. a\n2. ")).toBe("<ol><li>a</li>\n<li></li></ol>");
  });

  it("writes lists and tasks as before", () => {
    expect(slideToHTML("- a\n- b")).toBe("<ul><li>a</li>\n<li>b</li></ul>");
    expect(slideToHTML("- [x] done")).toBe('<ul><li class="task-item"><span class="task-checkbox checked">&#10003;</span> done</li></ul>');
    expect(slideToHTML("# Title\n\ntext")).toBe("<h1>Title</h1>\n<p>text</p>");
  });
});

describe("slideToHTML highlights", () => {
  it("draws plain and colored highlights without the emoji", () => {
    expect(slideToHTML("==🟣Key point== and ==this==")).toBe(
      '<p><mark class="md-highlight md-highlight-purple">Key point</mark> and <mark class="md-highlight">this</mark></p>',
    );
  });
});

// A note's direction is one of its properties (issue 145), and up to 4.7.0
// the properties of a note were its first two slides.
describe("parseSlides", () => {
  const texts = (content: string) => parseSlides(content).map((slide) => slide.content);

  it("starts at the first slide, not at the properties", () => {
    expect(texts("---\ndirection: rtl\n---\n# One\n\n---\n\n# Two\n")).toEqual(["# One", "# Two"]);
    expect(texts("---\r\ntitle: A\r\ntags:\r\n  - b\r\n---\r\n# One\r\n---\r\n# Two")).toEqual(["# One", "# Two"]);
  });

  it("keeps every slide of a note without properties", () => {
    expect(texts("# One\n---\n# Two")).toEqual(["# One", "# Two"]);
    expect(texts("---\n# One\n---\n# Two")).toEqual(["", "# One", "# Two"]);
    expect(texts("---\nWelcome to my talk\n---\n# Two")).toEqual(["", "Welcome to my talk", "# Two"]);
  });
});
