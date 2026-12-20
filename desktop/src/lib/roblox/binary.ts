/**
 * Roblox's binary files: `.rbxm` (a model) and `.rbxl` (a place).
 *
 * The format is described at https://dom.rojo.space/binary.html. A file is a
 * row of chunks: `INST` names a class and its instances, `PROP` holds one
 * property of every instance of a class, `PRNT` says which instance is
 * inside which. Numbers in a list are written byte by byte: first the
 * highest byte of each, then the next one.
 */

import { decompress } from "fzstd";
import { unpackLz4 } from "./lz4";
import { RbxError, WANTED, wantedName, type RbxCFrame, type RbxColor, type RbxInstance, type RbxVector } from "./types";

const MAGIC = [0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a];
const HEADER_BYTES = 32;
/** The most one chunk may unpack to. The largest place files stay far below it. */
const MAX_CHUNK_BYTES = 256 * 1024 * 1024;

const TYPE_STRING = 0x01;
const TYPE_FLOAT = 0x04;
const TYPE_COLOR = 0x0c;
const TYPE_VECTOR = 0x0e;
const TYPE_CFRAME = 0x10;
const TYPE_ENUM = 0x12;
const TYPE_COLOR_BYTES = 0x1a;

const damaged = () => new RbxError("This Roblox file is damaged: it ends too early or does not add up.");

export function isBinaryRbx(bytes: Uint8Array): boolean {
  return bytes.length >= HEADER_BYTES && MAGIC.every((byte, i) => bytes[i] === byte);
}

/** Reads a chunk from front to back. Every read checks that the bytes are there. */
class Reader {
  private at = 0;
  private readonly view: DataView;
  private static readonly text = new TextDecoder();

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Step over `count` bytes, and say where they began. */
  private take(count: number): number {
    const start = this.at;
    if (count < 0 || start + count > this.bytes.length) throw damaged();
    this.at = start + count;
    return start;
  }

  get done(): boolean {
    return this.at >= this.bytes.length;
  }

  byte(): number {
    return this.bytes[this.take(1)];
  }

  uint(): number {
    return this.view.getUint32(this.take(4), true);
  }

  plainFloat(): number {
    return this.view.getFloat32(this.take(4), true);
  }

  string(): string {
    const length = this.uint();
    const start = this.take(length);
    return Reader.text.decode(this.bytes.subarray(start, start + length));
  }

  /** `count` numbers of four bytes, as they are written. */
  uints(count: number): Uint32Array {
    const start = this.take(count * 4);
    const b = this.bytes;
    const values = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      const at = start + i;
      values[i] = (b[at] << 24) | (b[at + count] << 16) | (b[at + count * 2] << 8) | b[at + count * 3];
    }
    return values;
  }

  /** Fractions: the sign is the lowest bit instead of the highest. */
  floats(count: number): Float32Array {
    const values = this.uints(count);
    for (let i = 0; i < count; i++) values[i] = (values[i] >>> 1) | (values[i] << 31);
    return new Float32Array(values.buffer);
  }

  /** Numbers of instances: each is written as the step from the one before it. */
  references(count: number): Int32Array {
    const steps = this.uints(count);
    const values = new Int32Array(count);
    let last = 0;
    for (let i = 0; i < count; i++) {
      last = (last + ((steps[i] >>> 1) ^ -(steps[i] & 1))) | 0;
      values[i] = last;
    }
    return values;
  }

  vectors(count: number): RbxVector[] {
    const x = this.floats(count);
    const y = this.floats(count);
    const z = this.floats(count);
    return Array.from({ length: count }, (_, i): RbxVector => [x[i], y[i], z[i]]);
  }

  byteColors(count: number): RbxColor[] {
    const start = this.take(count * 3);
    const b = this.bytes;
    return Array.from({ length: count }, (_, i): RbxColor => [
      b[start + i] / 255,
      b[start + count + i] / 255,
      b[start + count * 2 + i] / 255,
    ]);
  }

  cframes(count: number): RbxCFrame[] {
    const rotations: number[][] = [];
    for (let i = 0; i < count; i++) {
      const id = this.byte();
      rotations.push(id === 0 ? Array.from({ length: 9 }, () => this.plainFloat()) : rotationOf(id));
    }
    return this.vectors(count).map((position, i) => ({ position, rotation: rotations[i] }));
  }
}

/** Right, top, back, left, bottom, front: the order Roblox counts directions in. */
const DIRECTIONS: RbxVector[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];

/**
 * The rotation that one of the 24 short ids stands for. A part turned in
 * right angles is written with one of these in place of nine numbers: the id
 * says which way the part's own x and y axes point.
 */
export function rotationOf(id: number): number[] {
  const x = DIRECTIONS[Math.floor((id - 1) / 6)];
  const y = DIRECTIONS[(id - 1) % 6];
  if (!x || !y || x[0] * y[0] + x[1] * y[1] + x[2] * y[2] !== 0) throw damaged();
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  // "+ 0" turns a -0 into 0.
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]].map((n) => n + 0);
}

/** One chunk's bytes, unpacked. */
function unpack(body: Uint8Array, size: number): Uint8Array {
  if (size > MAX_CHUNK_BYTES) throw new RbxError("This Roblox file is too large to show here.");
  const zstd = body[0] === 0x28 && body[1] === 0xb5 && body[2] === 0x2f && body[3] === 0xfd;
  try {
    const out = zstd ? decompress(body, new Uint8Array(size)) : unpackLz4(body, size);
    if (out.length !== size) throw damaged();
    return out;
  } catch {
    throw damaged();
  }
}

function readValues(reader: Reader, type: number, kind: (typeof WANTED)[keyof typeof WANTED], count: number): ArrayLike<unknown> | null {
  if (kind === "cframe" && type === TYPE_CFRAME) return reader.cframes(count);
  if (kind === "vector" && type === TYPE_VECTOR) return reader.vectors(count);
  if (kind === "float" && type === TYPE_FLOAT) return reader.floats(count);
  if (kind === "enum" && type === TYPE_ENUM) return reader.uints(count);
  if (kind === "color" && type === TYPE_COLOR_BYTES) return reader.byteColors(count);
  if (kind === "color" && type === TYPE_COLOR) return reader.vectors(count);
  return null;
}

/** The instances at the top of a binary file, each with the ones inside it. */
export function readBinaryRbx(bytes: Uint8Array): RbxInstance[] {
  if (!isBinaryRbx(bytes)) throw damaged();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(MAGIC.length, true) !== 0) {
    throw new RbxError("This Roblox file is of a newer version that Noteriv cannot read yet.");
  }

  const classes = new Map<number, RbxInstance[]>();
  const byReference = new Map<number, RbxInstance>();
  const roots: RbxInstance[] = [];
  const placed = new Set<RbxInstance>();

  let at = HEADER_BYTES;
  for (;;) {
    if (at + 16 > bytes.length) throw damaged();
    const name = String.fromCharCode(...bytes.subarray(at, at + 4));
    const packed = view.getUint32(at + 4, true);
    const size = view.getUint32(at + 8, true);
    at += 16;
    const length = packed || size;
    if (at + length > bytes.length) throw damaged();
    const body = bytes.subarray(at, at + length);
    at += length;

    if (name === "END\0") break;
    if (name !== "INST" && name !== "PROP" && name !== "PRNT") continue;
    const reader = new Reader(packed ? unpack(body, size) : body);

    if (name === "INST") {
      const id = reader.uint();
      const className = reader.string();
      reader.byte(); // Whether these are services. A list of marks follows the numbers then, which nothing here needs.
      const references = reader.references(reader.uint());
      const instances = Array.from(references, (reference): RbxInstance => {
        const instance = { className, name: className, properties: {}, children: [] };
        byReference.set(reference, instance);
        return instance;
      });
      classes.set(id, instances);
    } else if (name === "PROP") {
      const instances = classes.get(reader.uint());
      const property = reader.string();
      // A property may have no type and no values at all.
      if (!instances || reader.done) continue;
      const type = reader.byte();
      if (property === "Name" && type === TYPE_STRING) {
        for (const instance of instances) instance.name = reader.string();
        continue;
      }
      const wanted = wantedName(property);
      const values = wanted && readValues(reader, type, WANTED[wanted], instances.length);
      if (!wanted || !values) continue;
      instances.forEach((instance, i) => {
        (instance.properties as Record<string, unknown>)[wanted] = values[i];
      });
    } else {
      reader.byte(); // The version of this list.
      const count = reader.uint();
      const children = reader.references(count);
      const parents = reader.references(count);
      for (let i = 0; i < count; i++) {
        const child = byReference.get(children[i]);
        // An instance is in one place: a second mention would put it in the tree twice.
        if (!child || placed.has(child)) continue;
        placed.add(child);
        (byReference.get(parents[i])?.children ?? roots).push(child);
      }
    }
  }
  return roots;
}
