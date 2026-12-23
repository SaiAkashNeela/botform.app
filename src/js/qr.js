// QR Code encoder (ISO/IEC 18004): byte mode, UTF-8, versions 1-40.

// Error correction codewords per block, one base-36 digit per version.
const EC_LEN = {
  L: '7afkqikouikoqumosussssuuqsuuuuuuuuuuuuuu',
  M: 'agqiogimmqummoossqqqqsssssssssssssssssss',
  Q: 'dmiqioimkosqokuossqusuuuusuuuuuuuuuuuuuu',
  H: 'hsmgmsqqososmooussqsuouuuuuuuuuuuuuuuuuu',
};
// Error correction blocks per version, as steps from the version before; "4" means no change.
const BLOCK_STEPS = {
  L: '5444454446444464445545456445555555455565',
  M: '5445464454475454565654565665656666567666',
  Q: '5454646464466809367374666945767677677777',
  H: '545644556474946276844d067676777777778878',
};
const EC_BITS = { L: 1, M: 0, Q: 3, H: 2 };
const MASKS = [
  (x, y) => (x + y) % 2,
  (x, y) => y % 2,
  (x) => x % 3,
  (x, y) => (x + y) % 3,
  (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2,
  (x, y) => (x * y) % 6,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2,
];

// Multiplies in GF(256) modulo x^8 + x^4 + x^3 + x^2 + 1.
function mul(a, b) {
  let out = 0;
  for (; b; b >>= 1, a = (a << 1) ^ (a > 127 ? 0x11d : 0)) if (b & 1) out ^= a;
  return out;
}

const sizeOf = (version) => 17 + 4 * version;
const alignCount = (version) => (version > 1 ? Math.floor(version / 7) + 2 : 0);

function alignCentres(version) {
  const n = alignCount(version);
  // Even spacing, rounded up to an even step; version 32 is the standard's one exception.
  const step = version === 32 ? 26 : 2 * Math.ceil((2 * version + 2) / (n - 1));
  return Array.from({ length: n }, (_, i) => (i ? sizeOf(version) - 7 - (n - 1 - i) * step : 6));
}

// Whole codewords left once every function pattern is taken out of the square.
function codewords(version) {
  const size = sizeOf(version);
  const n = alignCount(version);
  const align = n && 25 * (n * n - 3) - 10 * (n - 2); // those on a timing line share 5 modules with it
  // Finders 3 * 64, format 31, timing 2 * (size - 16), version 36.
  return (size * size - 191 - 2 * size - align - (version > 6 ? 36 : 0)) >> 3;
}

const blockCount = (version, ecc) => [...BLOCK_STEPS[ecc].slice(0, version)].reduce((n, step) => n + parseInt(step, 36) - 4, 0);
const ecLength = (version, ecc) => parseInt(EC_LEN[ecc][version - 1], 36);
const dataLength = (version, ecc) => codewords(version) - ecLength(version, ecc) * blockCount(version, ecc);
const lengthBytes = (version) => (version < 10 ? 1 : 2);
// Mode and terminator are a nibble each, so together they cost exactly one byte.
const capacity = (version, ecc) => dataLength(version, ecc) - lengthBytes(version) - 1;

function fit(length, ecc) {
  const [level, last] = ecc === 'auto' ? ['M', 25] : [ecc, 40];
  if (!BLOCK_STEPS[level]) throw new RangeError(`Unknown error correction level: ${ecc}`);
  for (let version = 1; version <= last; version++) if (length <= capacity(version, level)) return [version, level];
  if (ecc === 'auto') return fit(length, 'L');
  throw new RangeError(`Text is too long for a QR code: ${length} bytes, the limit at level ${level} is ${capacity(40, level)}.`);
}

function dataCodewords(bytes, version, ecc) {
  const out = new Uint8Array(dataLength(version, ecc));
  const body = [bytes.length >> 8, bytes.length & 255, ...bytes].slice(-bytes.length - lengthBytes(version));
  // The 4-bit mode (0100) comes first, so every later byte straddles two codewords.
  let carry = 4;
  body.forEach((byte, i) => {
    out[i] = (carry << 4) | (byte >> 4);
    carry = byte & 15;
  });
  out[body.length] = carry << 4;
  for (let i = body.length + 1, pad = 0xec; i < out.length; i++, pad ^= 0xec ^ 0x11) out[i] = pad;
  return out;
}

// Product of (x - 2^i), leading 1 left out.
function generator(length) {
  let poly = [1];
  for (let root = 1; poly.length <= length; root = mul(root, 2)) poly = [...poly, 0].map((c, i) => c ^ mul(poly[i - 1], root));
  return poly.slice(1);
}

function remainder(data, gen) {
  let rem = gen.map(() => 0);
  for (const byte of data) {
    const lead = byte ^ rem[0];
    rem = gen.map((g, i) => rem[i + 1] ^ mul(g, lead));
  }
  return rem;
}

function interleave(data, version, ecc) {
  const count = blockCount(version, ecc);
  const short = Math.floor(data.length / count);
  const firstLong = count - (data.length % count);
  const gen = generator(ecLength(version, ecc));
  const blocks = [];
  for (let i = 0, at = 0; i < count; i++) blocks.push(data.subarray(at, at += short + (i >= firstLong)));
  const checks = blocks.map((block) => remainder(block, gen));
  const out = [];
  for (let i = 0; i <= short; i++) for (const block of blocks) if (i < block.length) out.push(block[i]);
  for (let i = 0; i < gen.length; i++) for (const check of checks) out.push(check[i]);
  return out;
}

// Appends the BCH remainder of value to value.
function bch(value, poly, bits) {
  let rem = value << bits;
  for (let i = 17; i >= bits; i--) if ((rem >> i) & 1) rem ^= poly << (i - bits);
  return (value << bits) | rem;
}

function drawFunctionPatterns(version, set) {
  const size = sizeOf(version);
  // Concentric squares: `light` lists the ring distances that stay light.
  const rings = (cx, cy, radius, light) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) set(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
    }
  };
  for (let i = 0; i < size; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) rings(x, y, 4, [2, 4]);
  const centres = alignCentres(version);
  const end = centres.length - 1;
  centres.forEach((x, i) => centres.forEach((y, j) => {
    // Three corners belong to the finders.
    if (i % end || j % end || (i && j)) rings(x, y, 2, [1]);
  }));
  if (version > 6) {
    const info = bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const cell = [Math.floor(i / 3), size - 11 + (i % 3)];
      set(...cell, (info >> i) & 1);
      set(...cell.reverse(), (info >> i) & 1);
    }
  }
}

function drawFormat(size, ecc, mask, set) {
  const info = bch((EC_BITS[ecc] << 3) | mask, 0x537, 10) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const bit = (info >> i) & 1;
    // One copy bends round the top-left finder, the other is split between the other two.
    if (i < 8) {
      set(8, i + (i > 5), bit);
      set(size - 1 - i, 8, bit);
    } else {
      set(i > 8 ? 14 - i : 7, 8, bit);
      set(8, size - 15 + i, bit);
    }
  }
  set(8, size - 8, 1);
}

// Two-module columns from the right, alternately up and down, skipping the timing column.
function drawData(size, stream, reserved, grid) {
  let bit = 0;
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const row = (up ? size - 1 - i : i) * size;
      for (const at of [row + right, row + right - 1]) {
        if (reserved[at]) continue;
        grid[at] = (stream[bit >> 3] >> (7 - (bit & 7))) & 1; // reads 0 past the end
        bit++;
      }
    }
  }
}

function penalty(grid, size) {
  let [score, dark] = [0, 0];
  for (const [along, across] of [[1, size], [size, 1]]) {
    for (let line = 0; line < size; line++) {
      let [run, recent] = [0, 0];
      for (let i = 0; i < size; i++) {
        const at = line * across + i * along;
        const bit = grid[at];
        run = i && bit === (recent & 1) ? run + 1 : 1;
        if (run === 5) score += 3;
        else if (run > 5) score++;
        // Finder look-alike 1011101 with four light modules on one side.
        recent = ((recent << 1) | bit) & 0x7ff;
        if (i > 9 && (recent === 0x5d0 || recent === 0x05d)) score += 40;
        if (along > 1) continue;
        dark += bit;
        if (i && line && bit === grid[at - 1] && bit === grid[at - size] && bit === grid[at - size - 1]) score += 3;
      }
    }
  }
  return score + 10 * Math.floor(Math.abs(dark / (size * size) - 0.5) * 20);
}

export function qrMatrix(text, { ecc = 'auto' } = {}) {
  const bytes = new TextEncoder().encode(text);
  const [version, level] = fit(bytes.length, ecc);
  const size = sizeOf(version);
  const base = new Uint8Array(size * size);
  const reserved = new Uint8Array(size * size);
  const reserve = (x, y, on) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return; // finder separators spill over the edge
    base[y * size + x] = on;
    reserved[y * size + x] = 1;
  };
  drawFunctionPatterns(version, reserve);
  drawFormat(size, level, 0, reserve); // holds the space; each mask writes its own below
  drawData(size, interleave(dataCodewords(bytes, version, level), version, level), reserved, base);

  let best;
  let lowest = Infinity;
  MASKS.forEach((flip, mask) => {
    const grid = base.map((bit, at) => (reserved[at] ? bit : bit ^ !flip(at % size, Math.floor(at / size))));
    drawFormat(size, level, mask, (x, y, on) => { grid[y * size + x] = on; });
    const score = penalty(grid, size);
    if (score < lowest) [best, lowest] = [grid, score];
  });
  return { size, version, ecc: level, get: (x, y) => x >= 0 && x < size && best[y * size + x] === 1 };
}

function eachRun({ size, get }, draw) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!get(x, y)) continue;
      const start = x;
      while (get(x, y)) x++;
      draw(start, y, x - start);
    }
  }
}

export function qrSVG(text, { quiet = 4, dark = '#13262b', light = '#ffffff', ecc } = {}) {
  const matrix = qrMatrix(text, { ecc });
  const side = matrix.size + 2 * quiet;
  let path = '';
  eachRun(matrix, (x, y, width) => { path += `M${x + quiet} ${y + quiet}h${width}v1h-${width}z`; });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="${light}"/><path fill="${dark}" d="${path}"/></svg>`;
}

// Whole pixels per module keep edges sharp; the default gives at least 1024px.
export function qrCanvas(text, canvas, { scale, quiet = 4, dark = '#13262b', light = '#ffffff', ecc } = {}) {
  const matrix = qrMatrix(text, { ecc });
  const modules = matrix.size + 2 * quiet;
  const px = Math.ceil(scale || 1024 / modules);
  const side = canvas.width = canvas.height = modules * px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, side, side);
  ctx.fillStyle = dark;
  eachRun(matrix, (x, y, width) => ctx.fillRect((x + quiet) * px, (y + quiet) * px, width * px, px));
  return canvas;
}
