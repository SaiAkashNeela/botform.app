// RFC 1951 inflate. Used instead of DecompressionStream, which unpacks tens of megabytes before anyone can count them.
// This one stops as soon as it's past the limit.

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Canonical Huffman table: how many codes of each length, and the symbols in code order. */
function table(lengths) {
  const count = new Array(16).fill(0);
  for (const n of lengths) count[n] += 1;
  count[0] = 0;
  const offset = new Array(16).fill(0);
  for (let i = 1; i < 16; i += 1) offset[i] = offset[i - 1] + count[i - 1];
  const symbols = [];
  lengths.forEach((n, symbol) => {
    if (n) {
      symbols[offset[n]] = symbol;
      offset[n] += 1;
    }
  });
  return { count, symbols };
}

// The tables of the format's fixed codes. Made once, because a hostile link can hold thousands of tiny blocks.
const FIXED = [
  table([...new Array(144).fill(8), ...new Array(112).fill(9), ...new Array(24).fill(7), ...new Array(8).fill(8)]),
  table(new Array(30).fill(5)),
];

export function inflateRaw(bytes, limit = Infinity) {
  let pos = 0;
  let hold = 0;
  let held = 0;
  const out = [];

  const bits = (n) => {
    while (held < n) {
      if (pos >= bytes.length) throw new Error('Unexpected end of data');
      hold |= bytes[pos] << held;
      pos += 1;
      held += 8;
    }
    const value = hold & ((1 << n) - 1);
    hold >>>= n;
    held -= n;
    return value;
  };

  const symbol = ({ count, symbols }) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let n = 1; n < 16; n += 1) {
      code |= bits(1);
      if (code - first < count[n]) return symbols[index + code - first];
      index += count[n];
      first = (first + count[n]) << 1;
      code <<= 1;
    }
    throw new Error('Bad code');
  };

  const block = (literals, distances) => {
    for (;;) {
      const s = symbol(literals);
      if (s === 256) return;
      if (s < 256) {
        out.push(s);
      } else {
        const length = LENGTH_BASE[s - 257] + bits(LENGTH_BITS[s - 257]);
        const d = symbol(distances);
        const start = out.length - DIST_BASE[d] - bits(DIST_BITS[d]);
        if (!(start >= 0)) throw new Error('Bad distance');
        for (let i = 0; i < length; i += 1) out.push(out[start + i]);
      }
      if (out.length > limit) throw new Error('Too long');
    }
  };

  for (let last = 0; !last;) {
    last = bits(1);
    const kind = bits(2);
    if (kind === 0) {
      hold = 0;
      held = 0;
      const length = bytes[pos] | (bytes[pos + 1] << 8);
      pos += 4;
      if (pos + length > bytes.length || out.length + length > limit) throw new Error('Bad block');
      for (let i = 0; i < length; i += 1) out.push(bytes[pos + i]);
      pos += length;
    } else if (kind === 1) {
      block(...FIXED);
    } else if (kind === 2) {
      const nLiterals = bits(5) + 257;
      const nDistances = bits(5) + 1;
      const nCodes = bits(4) + 4;
      const lengths = new Array(19).fill(0);
      for (let i = 0; i < nCodes; i += 1) lengths[CODE_ORDER[i]] = bits(3);
      const codes = table(lengths);
      const all = [];
      while (all.length < nLiterals + nDistances) {
        const s = symbol(codes);
        if (s < 16) {
          all.push(s);
        } else {
          const value = s === 16 ? all.at(-1) : 0;
          const times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
          for (let i = 0; i < times; i += 1) all.push(value);
        }
      }
      block(table(all.slice(0, nLiterals)), table(all.slice(nLiterals)));
    } else {
      throw new Error('Bad block');
    }
  }
  return Uint8Array.from(out);
}
