import { WidgetType } from "@codemirror/view";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { unloadPlayers } from "./renderers/media-player";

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
   * element too (issue 158).
   */
  eq(other: RenderedMarkdownWidget) {
    return (this.media !== null || this.html.includes('class="md-spoiler"')) && other.media === this.media && other.html === this.html && other.className === this.className;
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
