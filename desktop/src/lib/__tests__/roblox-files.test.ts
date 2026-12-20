import { describe, expect, it } from "vitest";
import { isBinaryRbx, readBinaryRbx, rotationOf } from "../roblox/binary";
import { unpackLz4 } from "../roblox/lz4";
import { rbxFocus, rbxScene, readRbx, type RbxSolid } from "../roblox/scene";
import { RbxError, type RbxInstance } from "../roblox/types";
import { readXmlRbx } from "../roblox/xml";

// A writer for the small files the tests read, after https://dom.rojo.space/binary.html.

const text = new TextEncoder();
const uint = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const string = (s: string) => [...uint(text.encode(s).length), ...text.encode(s)];

/** Numbers of four bytes, the highest byte of each first. */
function interleaved(numbers: number[]): number[] {
  return [24, 16, 8, 0].flatMap((shift) => numbers.map((n) => (n >>> shift) & 255));
}

function floats(numbers: number[]): number[] {
  const bits = new Uint32Array(new Float32Array(numbers).buffer);
  return interleaved([...bits].map((n) => ((n << 1) | (n >>> 31)) >>> 0));
}

function references(numbers: number[]): number[] {
  return interleaved(numbers.map((n, i) => n - (i > 0 ? numbers[i - 1] : 0)).map((n) => ((n << 1) ^ (n >> 31)) >>> 0));
}

function chunk(name: string, body: number[], packed?: number[]): number[] {
  const sizes = packed ? [...uint(packed.length), ...uint(body.length)] : [...uint(0), ...uint(body.length)];
  return [...text.encode(name.padEnd(4, "\0")), ...sizes, ...uint(0), ...(packed ?? body)];
}

const HEADER = [...text.encode("<roblox!"), 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, ...uint(0), ...uint(0), ...new Array(8).fill(0)];
const END = chunk("END", [...text.encode("</roblox>")]);

const classOf = (id: number, name: string, refs: number[]) => chunk("INST", [...uint(id), ...string(name), 0, ...uint(refs.length), ...references(refs)]);
const property = (id: number, name: string, type: number, values: number[]) => chunk("PROP", [...uint(id), ...string(name), type, ...values]);
const parents = (pairs: [number, number][]) => chunk("PRNT", [0, ...uint(pairs.length), ...references(pairs.map((p) => p[0])), ...references(pairs.map((p) => p[1]))]);
const file = (...chunks: number[][]) => new Uint8Array([...HEADER, ...chunks.flat(), ...END]);

/** Literals only: the plainest LZ4 block there is. */
function lz4(body: number[]): number[] {
  if (body.length < 15) return [body.length << 4, ...body];
  const rest = body.length - 15;
  return [0xf0, ...new Array(Math.floor(rest / 255)).fill(255), rest % 255, ...body];
}

describe("LZ4 blocks", () => {
  it("copies what was already written, also where the copy runs into itself", () => {
    // "ab", then 10 bytes from 2 back, then "!"
    const block = new Uint8Array([0x26, 97, 98, 2, 0, 0x10, 33]);
    expect(new TextDecoder().decode(unpackLz4(block, 13))).toBe("abababababab!");
  });

  it("reads lengths that go on over several bytes", () => {
    const body = Array.from({ length: 600 }, (_, i) => i & 255);
    expect([...unpackLz4(new Uint8Array(lz4(body)), 600)]).toEqual(body);
  });

  it.each([
    ["a copy from before the start", [0x10, 97, 9, 0], 5],
    ["literals past the end", [0x50, 97], 5],
    ["more than was said", [0x20, 97, 98], 1],
    ["less than was said", [0x20, 97, 98], 3],
    ["a length without an end", [0xf0, 255], 300],
    ["half a copy", [0x10, 97, 1], 5],
  ])("refuses %s", (_, block, size) => {
    expect(() => unpackLz4(new Uint8Array(block), size)).toThrow();
  });
});

describe("binary Roblox files", () => {
  it("reads instances, their names and what is inside what", () => {
    const roots = readBinaryRbx(
      file(
        classOf(0, "Model", [7]),
        classOf(1, "Part", [3, 12]),
        property(0, "Name", 1, string("Tower")),
        property(1, "Name", 1, [...string("Leg"), ...string("Brücke")]),
        parents([[3, 7], [12, 7], [7, -1]])
      )
    );
    expect(roots).toHaveLength(1);
    expect(roots[0]).toMatchObject({ className: "Model", name: "Tower" });
    expect(roots[0].children.map((child) => [child.className, child.name])).toEqual([["Part", "Leg"], ["Part", "Brücke"]]);
  });

  it("reads the two places of the format's description", () => {
    const hex = "02 00 4B C0 07 3E 08 9C 75 3D 95 46 7D 3F 1D 25 90 BE 58 6C 74 BF 84 C5 C3 3D 1E 4A 73 3F 6F 19 95 BE 9F A6 E0 BD";
    const bytes = hex.split(" ").map((byte) => parseInt(byte, 16));
    // The positions are written out anew: one number in the description's own is not the 5 it is said to be.
    const values = [...bytes, ...floats([1, 4]), ...floats([2, 5]), ...floats([3, 6])];
    const [first, second] = readBinaryRbx(file(classOf(0, "Part", [0, 1]), property(0, "CFrame", 0x10, values), parents([[0, -1], [1, -1]])));
    expect(first.properties.CFrame).toEqual({ position: [1, 2, 3], rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
    expect(second.properties.CFrame?.position).toEqual([4, 5, 6]);
    // CFrame.Angles(7, 8, 9): a turn about x, then y, then z.
    const [cx, sx, cy, sy, cz, sz] = [7, 8, 9].flatMap((angle) => [Math.cos(angle), Math.sin(angle)]);
    const angles = [cy * cz, -cy * sz, sy, cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy];
    second.properties.CFrame?.rotation.forEach((value, i) => expect(value).toBeCloseTo(angles[i], 5));
  });

  it("knows the 24 short rotations of the format's description", () => {
    const table: Record<number, [number, number, number]> = {
      0x02: [0, 0, 0], 0x03: [90, 0, 0], 0x05: [0, 180, 180], 0x06: [-90, 0, 0], 0x07: [0, 180, 90], 0x09: [0, 90, 90],
      0x0a: [0, 0, 90], 0x0c: [0, -90, 90], 0x0d: [-90, -90, 0], 0x0e: [0, -90, 0], 0x10: [90, -90, 0], 0x11: [0, 90, 180],
      0x14: [0, 180, 0], 0x15: [-90, -180, 0], 0x17: [0, 0, 180], 0x18: [90, 180, 0], 0x19: [0, 0, -90], 0x1b: [0, -90, -90],
      0x1c: [0, -180, -90], 0x1e: [0, 90, -90], 0x1f: [90, 90, 0], 0x20: [0, 90, 0], 0x22: [-90, 90, 0], 0x23: [0, -90, 180],
    };
    const times = (a: number[], b: number[]) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
    for (const [id, degrees] of Object.entries(table)) {
      const [x, y, z] = degrees.map((angle) => (angle * Math.PI) / 180);
      const aboutX = [1, 0, 0, 0, Math.cos(x), -Math.sin(x), 0, Math.sin(x), Math.cos(x)];
      const aboutY = [Math.cos(y), 0, Math.sin(y), 0, 1, 0, -Math.sin(y), 0, Math.cos(y)];
      const aboutZ = [Math.cos(z), -Math.sin(z), 0, Math.sin(z), Math.cos(z), 0, 0, 0, 1];
      // The description applies them in the order y, x, z.
      const expected = times(times(aboutY, aboutX), aboutZ).map((value) => Math.round(value) + 0);
      expect(rotationOf(Number(id)), `id ${id}`).toEqual(expected);
    }
    for (const id of [1, 4, 8, 0x24, 0x30, 255]) expect(() => rotationOf(id), `id ${id}`).toThrow(RbxError);
  });

  it("reads sizes, colors, transparency and kinds, and passes over the rest", () => {
    const [part] = readBinaryRbx(
      file(
        classOf(4, "Part", [0]),
        property(4, "size", 0x0e, [...floats([4]), ...floats([1.5]), ...floats([-2])]),
        property(4, "Color3uint8", 0x1a, [255, 0, 51]),
        property(4, "Transparency", 0x04, floats([0.25])),
        property(4, "shape", 0x12, interleaved([2])),
        property(4, "Anchored", 0x02, [1]),
        // A known name with a kind of value it never has.
        property(4, "Material", 0x01, string("Neon")),
        parents([[0, -1]])
      )
    );
    expect(part.properties).toEqual({ size: [4, 1.5, -2], Color3uint8: [1, 0, 0.2], Transparency: 0.25, shape: 2 });
  });

  it("reads packed chunks, with LZ4 and with zstd", () => {
    const body = [...uint(0), ...string("Name"), 1, ...string("Packed")];
    // A zstd frame with one raw block in it.
    const size = body.length;
    const header = (size << 3) | 1;
    const zstd = [0x28, 0xb5, 0x2f, 0xfd, 0x20, size, header & 255, (header >> 8) & 255, (header >> 16) & 255, ...body];
    for (const packed of [lz4(body), zstd]) {
      const [part] = readBinaryRbx(file(classOf(0, "Part", [0]), chunk("PROP", body, packed), parents([[0, -1]])));
      expect(part.name).toBe("Packed");
    }
  });

  it("puts an instance in one place, however often it is listed", () => {
    const roots = readBinaryRbx(file(classOf(0, "Folder", [0, 1]), parents([[1, 0], [0, -1], [1, -1], [0, 1]])));
    expect(roots).toHaveLength(1);
    expect(roots[0].children).toHaveLength(1);
    expect(roots[0].children[0].children).toHaveLength(0);
  });

  it("says so when a file is cut short, wherever that is", () => {
    const whole = file(classOf(0, "Part", [0, 1]), property(0, "Name", 1, [...string("A"), ...string("B")]), parents([[0, -1], [1, -1]]));
    expect(readBinaryRbx(whole)).toHaveLength(2);
    for (let length = 0; length < whole.length - "</roblox>".length; length++) {
      expect(() => readBinaryRbx(whole.slice(0, length)), `${length} bytes`).toThrow(RbxError);
    }
  });

  it("refuses counts that the file cannot hold", () => {
    const many = chunk("INST", [...uint(0), ...string("Part"), 0, ...uint(0xffffffff)]);
    expect(() => readBinaryRbx(file(many))).toThrow(RbxError);
    const huge = [...text.encode("PROP"), ...uint(4), ...uint(0xffffffff), ...uint(0), 1, 2, 3, 4];
    expect(() => readBinaryRbx(file(huge))).toThrow(RbxError);
  });

  it("refuses a version it does not know", () => {
    const bytes = file(parents([]));
    bytes[14] = 1;
    expect(isBinaryRbx(bytes)).toBe(true);
    expect(() => readBinaryRbx(bytes)).toThrow(/newer version/);
  });
});

const PART = `
  <Item class="Part" referent="RBX1">
    <Properties>
      <string name="Name">Tom &amp; &#74;erry</string>
      <CoordinateFrame name="CFrame"><X>1</X><Y>-2.5</Y><Z>3e1</Z><R00>0</R00><R01>0</R01><R02>1</R02><R10>0</R10><R11>1</R11><R12>0</R12><R20>-1</R20><R21>0</R21><R22>0</R22></CoordinateFrame>
      <Vector3 name="size"><X>4</X><Y>INF</Y><Z>2</Z></Vector3>
      <Color3uint8 name="Color3uint8">4294901811</Color3uint8>
      <token name="shape">0</token>
      <float name="Transparency">0.5</float>
      <bool name="Anchored">true</bool>
    </Properties>
    <Item class="Script"><Properties><ProtectedString name="Source"><![CDATA[if a < b then print("</Item>") end]]></ProtectedString><string name="Name">Run</string></Properties></Item>
  </Item>`;

describe("XML Roblox files", () => {
  it("reads instances with their properties, and scripts without being misled by them", () => {
    const [part, ...others] = readXmlRbx(`<roblox version="4"><Meta name="x">true</Meta><External>null</External>${PART}</roblox>`);
    expect(others).toHaveLength(0);
    expect(part).toMatchObject({ className: "Part", name: "Tom & Jerry" });
    expect(part.properties).toEqual({
      CFrame: { position: [1, -2.5, 30], rotation: [0, 0, 1, 0, 1, 0, -1, 0, 0] },
      size: [4, 0, 2],
      Color3uint8: [1, 0, 0.2],
      shape: 0,
      Transparency: 0.5,
    });
    expect(part.children.map((child) => [child.className, child.name, child.children.length])).toEqual([["Script", "Run", 0]]);
  });

  it("reads empty tags, comments and the older form of a color", () => {
    const source = `<?xml version="1.0"?><!-- made by a tool --><roblox version="4">
      <Item class="Folder"><Properties/><!-- <Item class="No"> --><Item class="Part"><Properties><string name="Name"/><Color3 name="Color"><R>1</R><G>0.5</G><B>0</B></Color3></Properties></Item></Item>
      <Item class="Folder"/></roblox>`;
    const roots = readXmlRbx(source);
    expect(roots.map((root) => root.children.length)).toEqual([1, 0]);
    expect(roots[0].children[0]).toMatchObject({ name: "", properties: { Color3uint8: [1, 0.5, 0] } });
  });

  it("says so when a file is cut short, or is something else", () => {
    expect(() => readXmlRbx(`<roblox version="4">${PART.slice(0, 300)}`)).toThrow(/damaged/);
    expect(() => readXmlRbx("<html></html>")).toThrow(/not a Roblox file/);
    expect(() => readRbx(new Uint8Array())).toThrow(RbxError);
    expect(() => readRbx(text.encode("hello"))).toThrow(RbxError);
  });

  it("is told from the binary kind by what is in the file", () => {
    expect(readRbx(text.encode(`<roblox version="4">${PART}</roblox>`))[0].name).toBe("Tom & Jerry");
    expect(readRbx(file(classOf(0, "Folder", [0]), parents([[0, -1]])))[0].className).toBe("Folder");
  });
});

const thing = (className: string, properties: RbxInstance["properties"] = {}, children: RbxInstance[] = []): RbxInstance => ({ className, name: className, properties, children });

describe("what is drawn of a Roblox file", () => {
  const only = (instance: RbxInstance) => {
    const { solids } = rbxScene([instance]);
    expect(solids).toHaveLength(1);
    return solids[0];
  };

  it("draws a part as a box, a ball, a cylinder or a wedge", () => {
    const size: [number, number, number] = [6, 2, 4];
    expect(only(thing("Part", { size }))).toMatchObject({ shape: "block", size, opacity: 1, standIn: false });
    expect(only(thing("Part", { size, shape: 0 }))).toMatchObject({ shape: "ball", size: [2, 2, 2] });
    expect(only(thing("Part", { size, shape: 2 }))).toMatchObject({ shape: "cylinder", size: [6, 2, 2] });
    expect(only(thing("Part", { size, shape: 3 }))).toMatchObject({ shape: "wedge", size });
    expect(only(thing("WedgePart", { size }))).toMatchObject({ shape: "wedge", size });
    expect(only(thing("CornerWedgePart", { size }))).toMatchObject({ shape: "cornerWedge", size });
    expect(only(thing("SpawnLocation", { size, shape: 0 }))).toMatchObject({ shape: "block", size });
    expect(only(thing("Part", { Material: 288 })).glows).toBe(true);
  });

  it("gives a part what a file leaves out", () => {
    expect(only(thing("Part"))).toMatchObject({ position: [0, 0, 0], rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], size: [4, 1.2, 2], opacity: 1 });
  });

  it("lets a mesh inside a part change its shape, size and place", () => {
    const mesh = thing("SpecialMesh", { MeshType: 3, Scale: [1, 0.5, 2], Offset: [0, 0, 1] });
    const CFrame = { position: [10, 0, 0] as [number, number, number], rotation: [0, 0, 1, 0, 1, 0, -1, 0, 0] };
    // Turned a quarter about y, the part's own z points along x.
    expect(only(thing("Part", { size: [2, 2, 2], CFrame }, [mesh]))).toMatchObject({ shape: "ball", size: [2, 1, 4], position: [11, 0, 0] });
    expect(only(thing("Part", {}, [thing("CylinderMesh")])).shape).toBe("pillar");
  });

  it("puts a box in place of a mesh that is not in the file, and counts it", () => {
    const scene = rbxScene([thing("MeshPart", { size: [1, 2, 3] }), thing("Part", { size: [1, 1, 1] }, [thing("SpecialMesh", { MeshType: 5, Scale: [9, 9, 9] })])]);
    expect(scene.standIns).toBe(2);
    expect(scene.solids.map((solid) => [solid.shape, solid.standIn, Math.max(...solid.size)]).sort()).toEqual([["block", true, 1], ["block", true, 3]]);
  });

  it("leaves out what cannot be seen, and parts whose numbers make no sense", () => {
    const scene = rbxScene([thing("Part", { Transparency: 1 }), thing("Part", { size: [NaN, 1, 1] }), thing("Part", { Transparency: 0.5 }), thing("Script")]);
    expect(scene.invisible).toBe(1);
    expect(scene.solids.map((solid) => solid.opacity)).toEqual([0.5]);
  });

  it("draws only the Workspace of a place", () => {
    const scene = rbxScene([thing("Workspace", {}, [thing("Terrain"), thing("Model", {}, [thing("Part")])]), thing("ServerStorage", {}, [thing("Part"), thing("Part")])]);
    expect(scene).toMatchObject({ place: true, terrain: true });
    expect(scene.solids).toHaveLength(1);
  });

  it("reads models nested a hundred thousand deep", () => {
    let nested = thing("Part");
    for (let i = 0; i < 100_000; i++) nested = thing("Model", {}, [nested]);
    expect(rbxScene([nested]).solids).toHaveLength(1);
  });
});

describe("where to look first", () => {
  const block = (x: number, z: number, size: [number, number, number]): RbxSolid => ({
    shape: "block", position: [x, 0, z], rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], size, color: [1, 1, 1], opacity: 1, glows: false, standIn: false,
  });
  const build = Array.from({ length: 100 }, (_, i) => block(i % 10, Math.floor(i / 10), [1, 1, 1]));

  it("looks past a ground plate and a few parts far away", () => {
    const focus = rbxFocus([...build, block(0, 0, [2000, 1, 2000]), block(900, 0, [1, 1, 1])]);
    expect(focus).not.toBeNull();
    expect(Math.max(...(focus?.max ?? []).map((high, i) => high - (focus?.min[i] ?? 0)))).toBeLessThan(15);
  });

  it("looks at all of a build that stands alone, and of one with few parts", () => {
    expect(rbxFocus(build)).toBeNull();
    expect(rbxFocus([block(0, 0, [500, 1, 500]), block(0, 0, [1, 1, 1])])).toBeNull();
    expect(rbxFocus([])).toBeNull();
  });
});
