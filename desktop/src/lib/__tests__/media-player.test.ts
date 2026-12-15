import { afterEach, describe, expect, it, vi } from "vitest";
import { cannotPlay, localMediaTag, noSupport, remoteMediaTag, unloadPlayers } from "@/components/markdown/renderers/media-player";
import { RenderedMarkdownWidget } from "@/components/markdown/widget";

describe("the player of a file in the vault", () => {
  it("starts as a button that names the file, with nothing loaded", () => {
    const html = localMediaTag("/vault/Clips/walk.mp4", "video", "walk.mp4");
    expect(html).toContain('data-local-media="/vault/Clips/walk.mp4"');
    expect(html).toContain('data-media-kind="video"');
    expect(html).toContain('class="md-media-start" role="button"');
    expect(html).toContain('<span class="md-media-name">walk.mp4</span>');
    expect(html).not.toMatch(/<video|<audio|src=/);
  });

  it("is written the same every time, so the editor keeps its element", () => {
    const first = localMediaTag("/vault/song.mp3", "audio", "song.mp3");
    expect(localMediaTag("/vault/song.mp3", "audio", "song.mp3")).toBe(first);
    expect(first).toContain("md-media-audio");
  });

  it("keeps a name with markup in it as text", () => {
    const html = localMediaTag('/vault/a"b<c>.mp4', "video", 'a"b<c> & d.mp4');
    expect(html).toContain('data-local-media="/vault/a&quot;b&lt;c&gt;.mp4"');
    expect(html).toContain("a&quot;b&lt;c&gt; &amp; d.mp4</span>");
    expect(html).not.toContain("<c>");
  });
});

describe("a file the system cannot play", () => {
  it("is named, with both reasons it may have", () => {
    expect(cannotPlay("talk.mkv", "video")).toBe(
      "talk.mkv cannot be played: this computer cannot read this kind of video, or the file is damaged."
    );
    expect(cannotPlay("", "audio")).toContain("This file cannot be played: this computer cannot read this kind of sound");
  });

  it("is told apart from an app that plays nothing at all", () => {
    expect(noSupport("clip.mp4")).toBe(
      "clip.mp4 cannot be played: this copy of the app has no support for sound and video."
    );
  });
});

describe("the player of a web address", () => {
  it("is the system's player, which fetches the file itself", () => {
    expect(remoteMediaTag("https://example.com/a.mp4?x=1&y=2", "video", "A clip")).toBe(
      '<video controls preload="metadata" class="md-embed-media md-embed-video-player" ' +
        'src="https://example.com/a.mp4?x=1&amp;y=2" title="A clip"></video>'
    );
    expect(remoteMediaTag("https://example.com/a.mp3", "audio", "")).toContain("<audio controls");
  });
});

describe("a widget that holds a player", () => {
  const html = localMediaTag("/vault/clip.mp4", "video", "clip.mp4");

  it("is the same widget for as long as its markup is, so a redraw leaves it playing", () => {
    const widget = new RenderedMarkdownWidget(html, "md-embed-wrapper md-embed-video", "player");
    expect(widget.eq(new RenderedMarkdownWidget(html, "md-embed-wrapper md-embed-video", "player"))).toBe(true);
    const other = localMediaTag("/vault/other.mp4", "video", "other.mp4");
    expect(widget.eq(new RenderedMarkdownWidget(other, "md-embed-wrapper md-embed-video", "player"))).toBe(false);
    expect(widget.eq(new RenderedMarkdownWidget(html, "md-embed-wrapper md-embed-audio", "player"))).toBe(false);
    expect(widget.eq(new RenderedMarkdownWidget(html, "md-embed-wrapper md-embed-video", "inside"))).toBe(false);
  });

  it("takes every click on it itself", () => {
    const widget = new RenderedMarkdownWidget(html, "md-embed-wrapper md-embed-video", "player");
    expect(widget.ignoreEvent({ type: "mousedown", target: null } as unknown as Event)).toBe(true);
    expect(widget.ignoreEvent({ type: "click", target: null } as unknown as Event)).toBe(true);
  });

  it("with a player inside it, an embedded note leaves the clicks on the player to the player, and no others", () => {
    const note = new RenderedMarkdownWidget(`<div>${html}</div>`, "md-embed-wrapper md-embed-block", "inside");
    expect(note.eq(new RenderedMarkdownWidget(`<div>${html}</div>`, "md-embed-wrapper md-embed-block", "inside"))).toBe(true);
    const on = (selector: string | null) =>
      ({ type: "mousedown", target: { closest: (asked: string) => (asked.includes(".md-media") ? selector : null) } }) as unknown as Event;
    expect(note.ignoreEvent(on(".md-media"))).toBe(true);
    expect(note.ignoreEvent(on(null))).toBe(false);
    // A widget without a player in it is clicked as before, wherever the click lands.
    const plain = new RenderedMarkdownWidget("<div>text</div>", "md-embed-wrapper md-embed-block");
    expect(plain.ignoreEvent(on(null))).toBe(false);
  });

  it("leaves every other widget as it was: drawn anew each time", () => {
    const plain = new RenderedMarkdownWidget("<b>x</b>", "md-bold");
    expect(plain.eq(new RenderedMarkdownWidget("<b>x</b>", "md-bold"))).toBe(false);
    expect(plain.eq(new RenderedMarkdownWidget("<b>x</b>", "md-bold", "player"))).toBe(false);
  });
});

describe("a player that is taken off the page", () => {
  /** A stand-in for a player on the page, which writes down what is done to it. */
  function player(done: string[], broken = false) {
    return {
      pause: () => done.push("pause"),
      removeAttribute: (name: string) => done.push(`remove ${name}`),
      load: () => {
        if (broken) throw new Error("gone");
        done.push("load");
      },
    };
  }
  const holding = (...players: unknown[]) =>
    ({ querySelectorAll: (asked: string) => (asked === "video,audio" ? players : []) }) as unknown as HTMLElement;

  it("stops and lets go of its file, which the page would otherwise keep in memory", () => {
    const first: string[] = [];
    const second: string[] = [];
    unloadPlayers(holding(player(first), player(second)));
    expect(first).toEqual(["pause", "remove src", "load"]);
    expect(second).toEqual(["pause", "remove src", "load"]);
  });

  it("goes on to the next player when one is already half gone, and does nothing without a place to look", () => {
    const first: string[] = [];
    const second: string[] = [];
    expect(() => unloadPlayers(holding(player(first, true), player(second)))).not.toThrow();
    expect(second).toEqual(["pause", "remove src", "load"]);
    expect(() => unloadPlayers(null)).not.toThrow();
    expect(() => unloadPlayers(undefined)).not.toThrow();
  });

  it("is what a widget with a player does when the editor is done with it, and no other widget", () => {
    const done: string[] = [];
    const html = localMediaTag("/vault/clip.mp4", "video", "clip.mp4");
    new RenderedMarkdownWidget(html, "md-embed-wrapper md-embed-video", "player").destroy(holding(player(done)));
    new RenderedMarkdownWidget(`<div>${html}</div>`, "md-embed-wrapper md-embed-block", "inside").destroy(holding(player(done)));
    expect(done).toEqual(["pause", "remove src", "load", "pause", "remove src", "load"]);
    const untouched: string[] = [];
    new RenderedMarkdownWidget("<b>x</b>", "md-bold").destroy(holding(player(untouched)));
    expect(untouched).toEqual([]);
  });
});

describe("an app with no support for sound and video", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  /** The player module as it is in an app whose page answers `answer` to every "can you play this". */
  async function moduleWhere(answer: string) {
    vi.resetModules();
    vi.stubGlobal("document", { createElement: () => ({ canPlayType: () => answer }) });
    return import("@/components/markdown/renderers/media-player");
  }

  it("is never handed a ready-made player: the file is named, with the reason", async () => {
    const player = await moduleWhere("");
    expect(player.systemPlays()).toBe(false);
    const said = '<span class="md-media-note">film.mp4 cannot be played: this copy of the app has no support for sound and video.</span>';
    expect(player.remoteMediaTag("https://example.com/film.mp4", "video", "film.mp4")).toBe(said);
    expect(player.playerOrNote('<video controls src="https://example.com/film.mp4"></video>', "film.mp4")).toBe(said);
    expect(player.playerOrNote("<audio controls></audio>", "<b>song</b>.mp3")).toContain("&lt;b&gt;song&lt;/b&gt;.mp3 cannot be played");
  });

  it("is told apart from one that plays: there the player is left as it is", async () => {
    const player = await moduleWhere("maybe");
    expect(player.systemPlays()).toBe(true);
    const ready = '<video controls src="https://example.com/film.mp4"></video>';
    expect(player.playerOrNote(ready, "film.mp4")).toBe(ready);
    expect(player.remoteMediaTag("https://example.com/film.mp4", "video", "film.mp4")).toContain("<video controls");
  });
});
