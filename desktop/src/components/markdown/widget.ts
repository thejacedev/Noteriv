import { WidgetType, type EditorView } from "@codemirror/view";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { unloadPlayers } from "./renderers/media-player";

/** Where a picture is in the note, as its markup says it (`renderers/images.ts`). */
const PLACE = / data-from="(\d+)" data-to="(\d+)"/g;

/**
 * A CodeMirror widget that renders HTML inline.
 *
 * Most callers pass markup this module generated itself, but the raw HTML block
 * renderer passes note content straight through, so everything is sanitized
 * here at the single point where it reaches the document.
 */
export class RenderedMarkdownWidget extends WidgetType {
  constructor(
    readonly html: string,
    readonly className: string,
    /** "player" for a sound or video player, "inside" for a widget with one in it. */
    readonly media: "player" | "inside" | null = null
  ) {
    super();
  }
  /**
   * A player, and an embedded note with a player in it, keeps its element
   * while its markup stays the same. Every other widget is drawn anew each
   * time the note is: the editor does that on every move of the cursor,
   * which would stop a video that is playing. It would also cover a spoiler
   * again that was just uncovered, so a widget with one in it keeps its
   * element too (issue 158), and so does one that holds a picture's data,
   * which can be millions of characters to go through again (issue 169).
   */
  eq(other: RenderedMarkdownWidget) {
    const kept = this.media !== null || this.html.includes('class="md-spoiler"') || this.html.includes(";base64,");
    return kept && other.media === this.media && other.html === this.html && other.className === this.className;
  }
  /**
   * Every letter typed above a picture moves it, and its markup says where it
   * is. When nothing else in it changed, only that is written: drawing a photo
   * anew at every letter made typing slow.
   */
  updateDOM(dom: HTMLElement, _view: EditorView, from: this) {
    if (!this.html.includes(";base64,") || from.media !== this.media || from.className !== this.className) return false;
    if (from.html.replace(PLACE, "") !== this.html.replace(PLACE, "")) return false;
    const pictures = dom.querySelectorAll("[data-from]");
    Array.from(this.html.matchAll(PLACE)).forEach(([, start, end], i) => {
      pictures[i]?.setAttribute("data-from", start);
      pictures[i]?.setAttribute("data-to", end);
    });
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = this.className;
    span.innerHTML = sanitizeHtml(this.html);
    return span;
  }
  /** The editor is done with the element: a player in it lets go of its file. */
  destroy(dom: HTMLElement) {
    if (this.media !== null) unloadPlayers(dom);
  }
  ignoreEvent(e: Event) {
    // A player takes every click on it: start, pause, the position, the volume.
    if (this.media === "player") return true;
    // So does one inside an embedded note. The rest of the note is clicked as before.
    const inside = e.target as Partial<HTMLElement> | null;
    if (this.media === "inside" && inside?.closest?.(".md-media, video, audio")) return true;
    // Let images handle their own clicks (for resize/select)
    if (this.className === "md-image") return true;
    // Let click events through for interactive elements (wikilinks, links, etc)
    if (e.type === "mousedown") {
      const target = e.target as HTMLElement;
      if (target.closest(".md-img-wrapper")) return true;
    }
    return false;
  }
}
