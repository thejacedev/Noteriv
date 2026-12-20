/**
 * Unpack one LZ4 block of a known size. Roblox files hold bare blocks,
 * without the frame an .lz4 file has around them.
 *
 * Throws when the block is damaged: it never reads past its end and never
 * writes more than `size` bytes.
 */
export function unpackLz4(packed: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  let to = 0;
  const damaged = () => new Error("damaged LZ4 block");

  /** A length of 15 goes on in the bytes that follow, up to the first that is not 255. */
  const longer = (length: number): number => {
    if (length !== 15) return length;
    for (;;) {
      if (at >= packed.length) throw damaged();
      const more = packed[at++];
      length += more;
      if (more !== 255) return length;
    }
  };

  while (at < packed.length) {
    const token = packed[at++];
    const literals = longer(token >> 4);
    if (at + literals > packed.length || to + literals > size) throw damaged();
    out.set(packed.subarray(at, at + literals), to);
    at += literals;
    to += literals;
    // The last sequence of a block has no copy after its literals.
    if (at === packed.length) break;

    if (at + 2 > packed.length) throw damaged();
    const back = packed[at] | (packed[at + 1] << 8);
    at += 2;
    const length = longer(token & 15) + 4;
    if (back === 0 || back > to || to + length > size) throw damaged();
    // Byte by byte: a copy may run into what it has just written.
    for (let i = 0; i < length; i++, to++) out[to] = out[to - back];
  }
  if (to !== size) throw damaged();
  return out;
}
