import { describe, expect, it } from "vitest";
import { pluginIcon } from "../plugin-icon";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const STAR = '<svg viewBox="0 0 16 16"><path d="M8 1l2 5h5" fill="currentColor"/></svg>';
const RED = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#e00"/></svg>';

/** The SVG that a picture's address holds. */
function drawn(icon: string): string {
  const shown = pluginIcon(icon);
  if (shown.kind !== "picture") throw new Error(`${shown.kind}, not a picture`);
  expect(shown.src.startsWith("data:image/svg+xml,")).toBe(true);
  return decodeURIComponent(shown.src.slice("data:image/svg+xml,".length));
}

describe("a plugin's icon", () => {
  it("is still one or two characters", () => {
    expect(pluginIcon("⎙")).toEqual({ kind: "text", text: "⎙" });
    expect(pluginIcon("🂠")).toEqual({ kind: "text", text: "🂠" });
    expect(pluginIcon("AB")).toEqual({ kind: "text", text: "AB" });
  });

  it("can be a picture in a data address", () => {
    expect(pluginIcon(PNG)).toEqual({ kind: "picture", src: PNG, tinted: false });
    expect(pluginIcon(` ${PNG}\n`)).toEqual({ kind: "picture", src: PNG, tinted: false });
  });

  it("can be an SVG, which is told what it is when it does not say", () => {
    expect(drawn(STAR)).toBe(STAR.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'));
    expect(drawn(RED)).toBe(RED);
  });

  it("takes an SVG as a drawing program writes it", () => {
    const saved = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Made > with -->\n<!DOCTYPE svg PUBLIC "a" "b">\n${RED}\n`;
    expect(drawn(saved)).toBe(saved.trim());
  });

  it("is drawn in the button's color when the SVG asks for it", () => {
    expect(pluginIcon(STAR)).toMatchObject({ tinted: true });
    expect(pluginIcon(RED)).toMatchObject({ tinted: false });
    expect(pluginIcon(`data:image/svg+xml,${encodeURIComponent(STAR)}`)).toEqual(pluginIcon(STAR));
    expect(pluginIcon(`data:image/svg+xml;utf8,${STAR}`)).toEqual(pluginIcon(STAR));
    expect(pluginIcon(`data:image/svg+xml;charset=utf-8;base64,${btoa(STAR)}`)).toEqual(pluginIcon(STAR));
  });

  it("keeps an address it cannot read as it is", () => {
    const odd = "data:image/svg+xml;base64,%%%";
    expect(pluginIcon(odd)).toEqual({ kind: "picture", src: odd, tinted: false });
  });

  it("has nothing in it that could end the address it is put in", () => {
    const shown = pluginIcon('<svg viewBox="0 0 1 1"><title>"); } body { display: none } url("</title></svg>');
    expect(shown.kind === "picture" && /["\s\\]/.test(shown.src)).toBe(false);
  });

  it("is a general one for a name, a web address, a file and what is no text", () => {
    for (const icon of ["list", "https://example.com/icon.png", "icon.png", "javascript:alert(1)", "data:text/html,<b>x</b>", "", "  ", undefined, null, 5, {}]) {
      expect(pluginIcon(icon)).toEqual({ kind: "none" });
    }
  });
});
