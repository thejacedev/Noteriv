/**
 * Roblox's XML files: `.rbxmx` (a model) and `.rbxlx` (a place).
 *
 * An `<Item>` is an instance. It holds its `<Properties>` and the items
 * inside it. Only what Roblox writes is read here: tags, attributes, text,
 * CDATA and the plain entities. It has no need of a page, so it runs in the
 * tests, and it never fetches or expands anything.
 */

import { RbxError, WANTED, wantedName, type RbxColor, type RbxInstance, type RbxProperties } from "./types";

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function plainText(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code: string) => {
    if (code[0] !== "#") return ENTITIES[code] ?? all;
    const number = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return number <= 0x10ffff ? String.fromCodePoint(number) : all;
  });
}

function attribute(tag: string, name: string): string {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return match ? plainText(match[1] ?? match[2]) : "";
}

/** Roblox writes INF, -INF and NAN. None of them can be drawn. */
function numberOf(text: string | undefined): number {
  const value = Number(text?.trim() || NaN);
  return Number.isFinite(value) ? value : 0;
}

/** A property's value from its own text and the text of the tags inside it. */
function valueOf(kind: (typeof WANTED)[keyof RbxProperties], text: string, parts: Map<string, string>): unknown {
  const part = (name: string) => numberOf(parts.get(name));
  switch (kind) {
    case "float":
    case "enum":
      return numberOf(text);
    case "vector":
      return parts.has("X") ? [part("X"), part("Y"), part("Z")] : undefined;
    case "cframe":
      return parts.has("R00")
        ? {
            position: [part("X"), part("Y"), part("Z")],
            rotation: ["R00", "R01", "R02", "R10", "R11", "R12", "R20", "R21", "R22"].map(part),
          }
        : undefined;
    case "color": {
      if (parts.has("R")) return [part("R"), part("G"), part("B")];
      if (!text.trim()) return undefined;
      // One number: opacity, red, green and blue, a byte each.
      const packed = numberOf(text) >>> 0;
      return [(packed >>> 16) & 255, (packed >>> 8) & 255, packed & 255].map((byte) => byte / 255) as RbxColor;
    }
  }
}

export function isXmlRbx(text: string): boolean {
  return /^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<roblox[\s>]/.test(text.slice(0, 4096));
}

/** The instances at the top of an XML file, each with the ones inside it. */
export function readXmlRbx(source: string): RbxInstance[] {
  if (!isXmlRbx(source)) throw new RbxError("This is not a Roblox file.");

  const roots: RbxInstance[] = [];
  const open: RbxInstance[] = [];
  let ended = false;
  // While inside <Properties>: how deep, the property being read, its own text and that of the tags in it.
  let depth = 0;
  let property = "";
  let inner = "";
  let text = "";
  let parts = new Map<string, string>();

  const add = (more: string) => {
    if (depth === 2) text += more;
    else if (depth === 3) parts.set(inner, (parts.get(inner) ?? "") + more);
  };

  const finish = () => {
    const instance = open[open.length - 1];
    if (!instance) return;
    if (property === "Name") {
      instance.name = text;
      return;
    }
    const wanted = wantedName(property);
    const value = wanted && valueOf(WANTED[wanted], text, parts);
    if (wanted && value !== undefined) (instance.properties as Record<string, unknown>)[wanted] = value;
  };

  let at = 0;
  while (!ended) {
    const tagAt = source.indexOf("<", at);
    if (tagAt < 0) break;
    if (tagAt > at && depth >= 2) add(plainText(source.slice(at, tagAt)));

    if (source.startsWith("<![CDATA[", tagAt)) {
      const end = source.indexOf("]]>", tagAt);
      if (end < 0) break;
      add(source.slice(tagAt + 9, end));
      at = end + 3;
      continue;
    }
    if (source.startsWith("<!--", tagAt)) {
      const end = source.indexOf("-->", tagAt);
      if (end < 0) break;
      at = end + 3;
      continue;
    }

    const end = source.indexOf(">", tagAt);
    if (end < 0) break;
    const tag = source.slice(tagAt + 1, end);
    at = end + 1;
    if (tag[0] === "?" || tag[0] === "!") continue;

    const closing = tag[0] === "/";
    const name = (closing ? tag.slice(1) : tag).match(/^[^\s/]+/)?.[0] ?? "";
    const empty = !closing && tag.endsWith("/");

    if (closing) {
      if (depth > 0) {
        if (depth === 2) finish();
        depth--;
      } else if (name === "Item") {
        open.pop();
      } else if (name === "roblox") {
        ended = true;
      }
    } else if (depth > 0) {
      depth++;
      if (depth === 2) {
        property = attribute(tag, "name");
        text = "";
        parts = new Map();
      } else if (depth === 3) {
        inner = name;
      }
      if (empty) {
        if (depth === 2) finish();
        depth--;
      }
    } else if (name === "Properties") {
      if (!empty) depth = 1;
    } else if (name === "Item") {
      const className = attribute(tag, "class") || "Instance";
      const instance: RbxInstance = { className, name: className, properties: {}, children: [] };
      (open[open.length - 1]?.children ?? roots).push(instance);
      if (!empty) open.push(instance);
    }
  }
  if (!ended) throw new RbxError("This Roblox file is damaged: it ends too early or does not add up.");
  return roots;
}
