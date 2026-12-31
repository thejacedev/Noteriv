/**
 * The icon a plugin gives its panel (issue 168): one or two characters, or a
 * picture. A picture comes as text, so that a plugin stays the two files it
 * is installed as: the SVG itself, or a `data:image/…` address, which holds a
 * PNG or any other kind. A web address is not taken. It would tell a server
 * each time the app starts, and show nothing without a connection.
 */
export type PluginIcon =
  | { kind: "text"; text: string }
  /** `tinted`: only its shape counts, and it is drawn in the color of the button it is on. */
  | { kind: "picture"; src: string; tinted: boolean }
  /** Nothing that can be drawn, such as the name of an icon: the button gets a general one. */
  | { kind: "none" };

/** An SVG, with what a drawing program may write above it. */
const SVG = /^(?:\s|<\?[^>]*>|<!--[\s\S]*?-->|<!doctype[^>]*>)*<svg[\s>]/i;
const PICTURE_ADDRESS = /^data:image\/[\w.+-]+[;,]/i;

/** The SVG inside a `data:image/svg+xml` address, or null when it holds something else. */
function svgIn(address: string): string | null {
  const parts = /^data:image\/svg\+xml((?:;[^;,]*)*),/i.exec(address);
  if (!parts) return null;
  const content = address.slice(parts[0].length);
  try {
    if (!/;base64$/i.test(parts[1])) return decodeURIComponent(content);
    return new TextDecoder().decode(Uint8Array.from(atob(content), (ch) => ch.charCodeAt(0)));
  } catch {
    return null;
  }
}

function fromSvg(svg: string): PluginIcon {
  // As a picture of its own an SVG is drawn only when it says what it is. In a page it need not.
  const whole = /<svg\b[^>]*\sxmlns\s*=/i.test(svg) ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  try {
    const src = `data:image/svg+xml,${encodeURIComponent(whole.trim())}`;
    return { kind: "picture", src, tinted: /\bcurrentColor\b/i.test(svg) };
  } catch {
    return { kind: "none" };
  }
}

/** What to draw for the `icon` a plugin gave. It is the plugin's own value, so it can be anything. */
export function pluginIcon(icon: unknown): PluginIcon {
  if (typeof icon !== "string" || icon.trim() === "") return { kind: "none" };
  if (SVG.test(icon)) return fromSvg(icon);
  const address = icon.trim();
  if (PICTURE_ADDRESS.test(address)) {
    const svg = svgIn(address);
    return svg !== null && SVG.test(svg) ? fromSvg(svg) : { kind: "picture", src: address, tinted: false };
  }
  return Array.from(icon).length <= 2 ? { kind: "text", text: icon } : { kind: "none" };
}
