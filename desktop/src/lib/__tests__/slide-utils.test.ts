import { describe, expect, it, vi } from "vitest";

// The sanitizer needs a page; what is tested here is that the converter
// returns at all, and what it wrote.
vi.mock("../sanitize-html", () => ({ sanitizeHtml: (html: string) => html }));

import { slideToHTML } from "../slide-utils";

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
