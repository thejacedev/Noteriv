/**
 * An HTML file in the colors of the app's theme (issue 142).
 *
 * The page's own background and text become the theme's, and every other
 * color keeps its place between or beside the two: a grey that was a little
 * darker than the page is a little off the theme's background again. Colors
 * that say something, such as a red warning or a blue button, stay that
 * color. Text never reads worse on what is behind it than it did.
 *
 * Lightness is compared in OKLab, where equal steps look equal.
 */

/** Red, green and blue from 0 to 1, and how opaque. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
  alpha: number;
}

interface Lab {
  l: number;
  a: number;
  b: number;
}

export interface ThemeColors {
  background: Rgb;
  text: Rgb;
  accent: Rgb;
}

const NUMBER = String.raw`([-+]?[\d.]+(?:e[-+]?\d+)?)(%?)`;
const RGB = new RegExp(String.raw`^rgba?\(\s*${NUMBER}[\s,]+${NUMBER}[\s,]+${NUMBER}(?:\s*[,/]\s*${NUMBER})?\s*\)$`, "i");
const SRGB = new RegExp(String.raw`^color\(\s*srgb\s+${NUMBER}\s+${NUMBER}\s+${NUMBER}(?:\s*/\s*${NUMBER})?\s*\)$`, "i");

const limit = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));

/** A color as a browser gives it back for a style. Null for one in another form, which is then left as it is. */
export function readColor(css: string): Rgb | null {
  const value = css.trim();
  const match = RGB.exec(value) ?? SRGB.exec(value);
  if (!match) return null;
  const whole = /^rgb/i.test(value) ? 255 : 1;
  const part = (i: number) => limit(match[i + 1] ? Number(match[i]) / 100 : Number(match[i]) / whole, 0, 1);
  const alpha = match[7] === undefined ? 1 : limit(match[8] ? Number(match[7]) / 100 : Number(match[7]), 0, 1);
  return { r: part(1), g: part(3), b: part(5), alpha };
}

export function writeColor({ r, g, b, alpha }: Rgb): string {
  const [red, green, blue] = [r, g, b].map((part) => Math.round(limit(part, 0, 1) * 255));
  return alpha >= 1 ? `rgb(${red}, ${green}, ${blue})` : `rgba(${red}, ${green}, ${blue}, ${Math.round(alpha * 1000) / 1000})`;
}

const toLinear = (part: number) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
const fromLinear = (part: number) => (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055);

function toLab({ r, g, b }: Rgb): Lab {
  const [red, green, blue] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function linearOf({ l, a, b }: Lab): number[] {
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
}

/** The color, with as much of its saturation as a screen can show at that lightness. */
function toRgb(color: Lab): Rgb {
  const l = limit(color.l, 0, 1);
  let linear = linearOf({ ...color, l });
  for (let keep = 0.95; keep > 0 && linear.some((part) => part < -0.0005 || part > 1.0005); keep -= 0.05) {
    linear = linearOf({ l, a: color.a * keep, b: color.b * keep });
  }
  const [r, g, b] = linear.map((part) => fromLinear(limit(part, 0, 1)));
  return { r, g, b, alpha: 1 };
}

const luminance = ({ r, g, b }: Rgb) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** How well one color reads on the other, from 1 to 21 (WCAG). */
export function contrast(one: Rgb, other: Rgb): number {
  const [low, high] = [luminance(one), luminance(other)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

function over(top: Rgb, below: Rgb): Rgb {
  const mix = (x: number, y: number) => x * top.alpha + y * (1 - top.alpha);
  return { r: mix(top.r, below.r), g: mix(top.g, below.g), b: mix(top.b, below.b), alpha: 1 };
}

/** What is behind a text: the color in the page as written, and in the theme. */
export interface Surface {
  was: Rgb;
  is: Rgb;
}

export interface PageMapping {
  /** The page itself. */
  page: Surface;
  /** A background on another one. */
  surface: (color: Rgb, below: Surface) => Surface;
  /** A background's color as it is to be written: one that lets the background below through still does. */
  background: (color: Rgb, below: Surface) => Rgb;
  /** A line, or a shape that is not read: it stands out from the background as much as it did. */
  line: (color: Rgb, on: Surface) => Rgb;
  /** Text: as a line, and it reads as well as it did, up to a contrast of 4.5. */
  text: (color: Rgb, on: Surface) => Rgb;
}

/** Text that reads no better than this is not meant for the background it seems to be on. */
const UNREADABLE = 1.25;
const READS_WELL = 4.5;

export function mapPage(pageBackground: Rgb | null, pageText: Rgb, theme: ThemeColors): PageMapping {
  const lightText = toLab(pageText).l > 0.6;
  const background = pageBackground ?? (lightText ? { r: 0, g: 0, b: 0, alpha: 1 } : { r: 1, g: 1, b: 1, alpha: 1 });
  const from = toLab(background);
  let to = toLab(pageText);
  // A page whose text and background are close has its real text elsewhere.
  if (Math.abs(to.l - from.l) < 0.3) to = { l: from.l > 0.5 ? 0 : 1, a: 0, b: 0 };
  const themeFrom = toLab(theme.background);
  const themeTo = toLab(theme.text);
  const range = to.l - from.l;
  const themeRange = themeTo.l - themeFrom.l;
  /** A light page in a dark theme, or the other way round. */
  const turned = range > 0 !== themeRange > 0;
  const darkTheme = themeRange > 0;

  /** The page's own tint is taken off, up to where it is a tint and not a color. */
  const tint = (color: Lab) => {
    const strength = Math.hypot(color.a, color.b);
    const keep = strength > 0.06 ? 0.06 / strength : 1;
    return { a: color.a * keep, b: color.b * keep };
  };
  const [fromTint, toTint] = [tint(from), tint(to)];

  /** A color of the page at another lightness, in the theme's tint for that lightness. */
  const atLightness = (color: Lab, l: number): Lab => {
    const place = limit((color.l - from.l) / range, 0, 1);
    const themePlace = limit((l - themeFrom.l) / themeRange, 0, 1);
    const part = (key: "a" | "b") =>
      color[key] - (fromTint[key] + (toTint[key] - fromTint[key]) * place) + themeFrom[key] + (themeTo[key] - themeFrom[key]) * themePlace;
    return { l, a: part("a"), b: part("b") };
  };

  /** How much of a color, and not a grey, it is: from 0 to 1. */
  const colorful = (color: Lab) => limit((Math.hypot(color.a, color.b) - 0.06) / 0.08, 0, 1);

  const surfaceOf = (color: Rgb): Rgb => {
    const lab = toLab(color);
    let place = limit((lab.l - from.l) / range, -0.2, 1.2);
    // A dark block on a light page is still a dark one in a dark theme.
    if (turned && place > 0.5) place = Math.max(0, 1 - place);
    const mapped = themeFrom.l + place * themeRange;
    // A colored area keeps its own lightness, as long as that is not a glare in the theme.
    const own = turned ? (darkTheme ? Math.min(lab.l, 0.62) : Math.max(lab.l, 0.5)) : lab.l;
    return toRgb(atLightness(lab, mapped + (own - mapped) * colorful(lab)));
  };

  const page: Surface = { was: background, is: { ...theme.background, alpha: 1 } };
  const same = (one: Rgb, other: Rgb) => Math.abs(one.r - other.r) + Math.abs(one.g - other.g) + Math.abs(one.b - other.b) < 0.006;

  const surface = (color: Rgb, below: Surface): Surface => {
    const was = over(color, below.was);
    if (same(was, below.was)) return below;
    return { was, is: same(was, page.was) ? page.is : surfaceOf(was) };
  };

  const line = (color: Rgb, on: Surface): Rgb => {
    const [lab, was, is] = [toLab(color), toLab(on.was), toLab(on.is)];
    const step = lab.l - was.l;
    // In a colored area the steps are the page's own; on the theme's greys they are the theme's.
    const scale = Math.abs(themeRange / range);
    const size = Math.abs(step) * (scale + (1 - scale) * colorful(was));
    const lighter = turned ? darkTheme : step > 0;
    return { ...toRgb(atLightness(lab, limit(is.l + (lighter ? size : -size), 0, 1))), alpha: color.alpha };
  };

  const text = (color: Rgb, on: Surface): Rgb => {
    const before = contrast(over(color, on.was), on.was);
    if (before < UNREADABLE) return color;
    const wanted = Math.min(before, READS_WELL);
    const mapped = line(color, on);
    const reads = (candidate: Rgb) => contrast(over(candidate, on.is), on.is);
    let best = mapped;
    if (reads(best) >= wanted) return best;
    const start = toLab(mapped);
    const up = start.l >= toLab(on.is).l;
    for (const direction of up ? [1, -1] : [-1, 1]) {
      for (let l = start.l; l >= 0 && l <= 1; l += direction * 0.02) {
        const candidate = { ...toRgb({ ...start, l }), alpha: color.alpha };
        if (reads(candidate) >= wanted) return candidate;
        if (reads(candidate) > reads(best)) best = candidate;
      }
    }
    return best;
  };

  return {
    page,
    surface,
    background: (color, below) => {
      const { is } = surface(color, below);
      if (color.alpha >= 1) return is;
      const part = (key: "r" | "g" | "b") => limit((is[key] - below.is[key] * (1 - color.alpha)) / color.alpha, 0, 1);
      return { r: part("r"), g: part("g"), b: part("b"), alpha: color.alpha };
    },
    line,
    text,
  };
}

const COLOR_IN_IMAGE = /(?:rgba?|color)\([^()]*\)/gi;
const SVG = "http://www.w3.org/2000/svg";
const PSEUDO_MARK = "data-noteriv-look";
/** What a browser gives a link the page says nothing about. */
const PLAIN_LINK = "rgb(0, 0, 238)";

type Styles = [name: string, value: string][];

/** What is behind an element, or null when that is a picture: what stands on one keeps its colors. */
type Behind = Surface | null;

function look(style: CSSStyleDeclaration, below: Behind, map: PageMapping, theme: ThemeColors, isSvg: boolean): { styles: Styles; behind: Behind } {
  const styles: Styles = [];
  const set = (name: string, color: Rgb) => styles.push([name, writeColor(color)]);
  let behind = below;

  const image = style.backgroundImage;
  const background = readColor(style.backgroundColor);
  const lettersOnly = /\btext\b/.test(style.getPropertyValue("background-clip") || style.getPropertyValue("-webkit-background-clip"));
  // What covers a picture is a background like any other.
  if (!behind && background && background.alpha > 0.95) behind = map.page;
  if (behind && background && background.alpha > 0) {
    // One that lets what is below through and is laid over the page may be over a picture.
    if (background.alpha < 1 && /absolute|fixed/.test(style.position)) {
      behind = null;
    } else {
      set("background-color", map.background(background, behind));
      behind = map.surface(background, behind);
    }
  }
  if (behind && image && image !== "none") {
    if (/url\(|image-set\(|element\(|paint\(/i.test(image)) {
      behind = null;
    } else {
      const on: Surface = behind;
      const parts: Surface[] = [];
      const mapped = image.replace(COLOR_IN_IMAGE, (written) => {
        const color = readColor(written);
        if (!color) return written;
        if (lettersOnly) return writeColor(map.text(color, on));
        parts.push(map.surface(color, on));
        return writeColor(map.background(color, on));
      });
      if (mapped !== image) styles.push(["background-image", mapped]);
      if (parts.length > 0) {
        const mean = (key: keyof Surface): Rgb => ({
          r: parts.reduce((sum, part) => sum + part[key].r, 0) / parts.length,
          g: parts.reduce((sum, part) => sum + part[key].g, 0) / parts.length,
          b: parts.reduce((sum, part) => sum + part[key].b, 0) / parts.length,
          alpha: 1,
        });
        behind = { was: mean("was"), is: mean("is") };
      }
    }
  }
  if (!behind) return { styles, behind };

  const color = readColor(style.color);
  // A link the page says nothing about is the theme's, as one in a note is.
  const accented = contrast(theme.accent, behind.is) >= 3;
  const textColor = (css: string, own: Rgb, on: Surface) => (css === PLAIN_LINK && accented ? theme.accent : map.text(own, on));
  if (color && color.alpha > 0) set("color", textColor(style.color, color, behind));
  for (const side of ["top", "right", "bottom", "left"]) {
    if (parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0) {
      const line = readColor(style.getPropertyValue(`border-${side}-color`));
      if (line && line.alpha > 0) set(`border-${side}-color`, map.line(line, behind));
    }
  }
  if (style.getPropertyValue("text-decoration-line") !== "none") {
    const css = style.getPropertyValue("text-decoration-color");
    const line = readColor(css);
    if (line && line.alpha > 0) set("text-decoration-color", textColor(css, line, behind));
  }
  if (isSvg) {
    for (const name of ["fill", "stroke", "stop-color"]) {
      const part = readColor(style.getPropertyValue(name));
      if (part && part.alpha > 0) set(name, map.line(part, behind));
    }
  }
  return { styles, behind };
}

/** The first background of the page's root and body that covers anything. Null when they have none. */
function pageBackground(view: Window, doc: Document): Rgb | null {
  for (const el of [doc.documentElement, doc.body]) {
    const color = el && readColor(view.getComputedStyle(el).backgroundColor);
    if (color && color.alpha > 0.5) return { ...color, alpha: 1 };
  }
  return null;
}

/** Puts a page into the theme's colors. Returns the call that gives it its own back. */
export function applyTheme(doc: Document, theme: ThemeColors): () => void {
  const view = doc.defaultView;
  const { body, documentElement: root } = doc;
  if (!view || !body) return () => {};

  const sheet = doc.createElement("style");
  // A color that fades into another would be read half way.
  sheet.textContent = "*, *::before, *::after { transition: none !important; }";
  (doc.head ?? root).append(sheet);

  const ownBackground = pageBackground(view, doc);
  const bare = !ownBackground && [root, body].every((el) => view.getComputedStyle(el).backgroundImage === "none");
  const map = mapPage(ownBackground, readColor(view.getComputedStyle(body).color) ?? { r: 0, g: 0, b: 0, alpha: 1 }, theme);
  const darkTheme = luminance(theme.background) < luminance(theme.text);

  // Everything is read before anything is changed.
  const behind = new Map<Element, Behind>();
  const found: { el: Element; styles: Styles }[] = [];
  const pseudos: { el: Element; name: string; styles: Styles }[] = [];
  for (const el of [root, body, ...body.querySelectorAll("*")]) {
    const below = el.parentElement ? behind.get(el.parentElement) : map.page;
    const own = look(view.getComputedStyle(el), below === undefined ? map.page : below, map, theme, el.namespaceURI === SVG);
    behind.set(el, own.behind);
    if (own.styles.length > 0) found.push({ el, styles: own.styles });
    for (const name of ["::before", "::after"]) {
      const style = view.getComputedStyle(el, name);
      if (style.content === "none" || style.content === "normal" || !style.content) continue;
      const { styles } = look(style, own.behind, map, theme, false);
      if (styles.length > 0) pseudos.push({ el, name, styles });
    }
  }

  const before: [Element, string | null][] = [];
  for (const { el, styles } of found) {
    const { style } = el as HTMLElement | SVGElement;
    if (!style) continue;
    before.push([el, el.getAttribute("style")]);
    for (const [name, value] of styles) style.setProperty(name, value, "important");
  }
  const rules = pseudos.map(({ el, name, styles }, i) => {
    el.setAttribute(PSEUDO_MARK, `${el.getAttribute(PSEUDO_MARK) ?? ""} ${i}`.trim());
    // The part in :not() is what makes the rule win over the page's own.
    return `[${PSEUDO_MARK}~="${i}"]:not(#_#_#_)${name} { ${styles.map(([key, value]) => `${key}: ${value} !important`).join("; ")} }`;
  });
  sheet.textContent += [
    "",
    `:root { color-scheme: ${darkTheme ? "dark" : "light"} !important; }`,
    bare ? `:root { background-color: ${writeColor(theme.background)} !important; }` : "",
    ...rules,
  ].join("\n");

  return () => {
    for (const [el, style] of before) {
      if (style === null) el.removeAttribute("style");
      else el.setAttribute("style", style);
    }
    for (const { el } of pseudos) el.removeAttribute(PSEUDO_MARK);
    sheet.remove();
  };
}
