import { describe, expect, it } from "vitest";
import { tabKindOf } from "../tab-kind";

describe("tabKindOf", () => {
  it("names the view of a file that has one of its own", () => {
    expect(tabKindOf("/v/Sketch.drawing")).toBe("drawing");
    expect(tabKindOf("/v/Map.canvas")).toBe("canvas");
    expect(tabKindOf("/v/paper.pdf")).toBe("pdf");
    expect(tabKindOf("/v/Photo.PNG")).toBe("image");
    expect(tabKindOf("/v/talk.mp3")).toBe("media");
    expect(tabKindOf("/v/clip.mp4")).toBe("media");
    expect(tabKindOf("/v/Books.base")).toBe("base");
  });

  it("names none for what opens as text", () => {
    expect(tabKindOf("/v/Note.md")).toBeUndefined();
    expect(tabKindOf("/v/Note.markdown")).toBeUndefined();
    expect(tabKindOf("/v/Tasks.board.md")).toBeUndefined();
    expect(tabKindOf("/v/list.txt")).toBeUndefined();
    expect(tabKindOf("C:\\v\\About pdf.md")).toBeUndefined();
  });
});
