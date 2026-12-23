import assert from 'node:assert/strict';
import { test } from 'node:test';
import { qrCanvas, qrMatrix, qrSVG } from '../src/js/qr.js';

// Reference data from ISO/IEC 18004, kept apart from the encoder's own tables.
const CAPACITY = {
  L: [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858, 929, 1003, 1091, 1171, 1273, 1367, 1465, 1528, 1628, 1732, 1840, 1952, 2068, 2188, 2303, 2431, 2563, 2699, 2809, 2953],
  M: [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331],
  Q: [11, 20, 32, 46, 60, 74, 86, 108, 130, 151, 177, 203, 241, 258, 292, 322, 364, 394, 442, 482, 509, 565, 611, 661, 715, 751, 805, 868, 908, 982, 1030, 1112, 1168, 1228, 1283, 1351, 1423, 1499, 1579, 1663],
  H: [7, 14, 24, 34, 44, 58, 64, 84, 98, 119, 137, 155, 177, 194, 220, 250, 280, 310, 338, 382, 403, 439, 461, 511, 535, 593, 625, 658, 698, 742, 790, 842, 898, 958, 983, 1051, 1093, 1139, 1219, 1273],
};
const BLOCKS = {
  L: '1 1 1 1 1 2 2 2 2 4 4 4 4 4 6 6 6 6 7 8 8 9 9 10 12 12 12 13 14 15 16 17 18 19 19 20 21 22 24 25',
  M: '1 1 1 2 2 4 4 4 5 5 5 8 9 9 10 10 11 13 14 16 17 17 18 20 21 23 25 26 28 29 31 33 35 37 38 40 43 45 47 49',
  Q: '1 1 2 2 4 4 6 6 8 8 8 10 12 16 12 17 16 18 21 20 23 23 25 27 29 34 34 35 38 40 43 45 48 51 53 56 59 62 65 68',
  H: '1 1 2 4 4 4 5 6 8 8 11 11 16 16 18 16 19 21 25 25 25 34 30 32 35 37 40 42 45 48 51 54 57 60 63 66 70 74 77 81',
};
const ALIGN = ['', '6 18', '6 22', '6 26', '6 30', '6 34', '6 22 38', '6 24 42', '6 26 46', '6 28 50', '6 30 54', '6 32 58', '6 34 62', '6 26 46 66', '6 26 48 70', '6 26 50 74', '6 30 54 78', '6 30 56 82', '6 30 58 86', '6 34 62 90', '6 28 50 72 94', '6 26 50 74 98', '6 30 54 78 102', '6 28 54 80 106', '6 32 58 84 110', '6 30 58 86 114', '6 34 62 90 118', '6 26 50 74 98 122', '6 30 54 78 102 126', '6 26 52 78 104 130', '6 30 56 82 108 134', '6 34 60 86 112 138', '6 30 58 86 114 142', '6 34 62 90 118 146', '6 30 54 78 102 126 150', '6 24 50 76 102 128 154', '6 28 54 80 106 132 158', '6 32 58 84 110 136 162', '6 26 54 82 110 138 166', '6 30 58 86 114 142 170']
  .map((row) => row.split(' ').filter(Boolean).map(Number));
const LEVELS = ['L', 'M', 'Q', 'H'];
const FORMAT_LEVEL = ['M', 'L', 'H', 'Q'];
const MASKS = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];

// Polynomial remainder over GF(2): zero for a valid BCH codeword.
const mod2 = (value, poly) => {
  const top = (n) => n.toString(2).length;
  while (value && top(value) >= top(poly)) value ^= poly << (top(value) - top(poly));
  return value;
};
const readBits = (qr, cells) => cells.reduce((n, [x, y]) => n * 2 + (qr.get(x, y) ? 1 : 0), 0);

// Most significant bit first, both copies.
function formatInfo(qr) {
  const s = qr.size;
  const one = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]];
  const two = [1, 2, 3, 4, 5, 6, 7].map((n) => [8, s - n]).concat([8, 7, 6, 5, 4, 3, 2, 1].map((n) => [s - n, 8]));
  return [one, two].map((cells) => readBits(qr, cells) ^ 0b101010000010010);
}

function versionInfo(qr) {
  const cells = [];
  for (let a = 5; a >= 0; a--) for (let b = 9; b <= 11; b++) cells.push([a, qr.size - b]);
  return [cells, cells.map(([x, y]) => [y, x])].map((list) => readBits(qr, list));
}

function isFunction(x, y, version) {
  const s = 17 + 4 * version;
  if (x === 6 || y === 6) return true;
  if ((x < 9 && y < 9) || (x >= s - 8 && y < 9) || (x < 9 && y >= s - 8)) return true;
  if (version > 6 && ((x < 6 && y >= s - 11) || (y < 6 && x >= s - 11))) return true;
  const near = (v) => ALIGN[version - 1].find((c) => Math.abs(c - v) < 3);
  const [cx, cy] = [near(x), near(y)];
  if (!cx || !cy) return false;
  return !((cx === 6 && cy === 6) || (cx === 6 && cy === s - 7) || (cx === s - 7 && cy === 6));
}

// Bitwise field multiply, so no log tables are shared with the encoder.
function gf(a, b) {
  let out = 0;
  for (; b; b >>= 1, a = (a << 1) ^ (a & 128 ? 0x11d : 0)) if (b & 1) out ^= a;
  return out;
}
const TIMES = Array.from({ length: 30 }, (_, i) => {
  let root = 1;
  while (i--) root = gf(root, 2);
  return Uint8Array.from({ length: 256 }, (__, v) => gf(v, root));
});

function decode(qr) {
  const { size } = qr;
  const version = (size - 17) / 4;
  const [format, copy] = formatInfo(qr);
  assert.equal(format, copy);
  assert.equal(mod2(format, 0b10100110111), 0, 'format BCH');
  const level = FORMAT_LEVEL[format >> 13];
  const mask = MASKS[(format >> 10) & 7];

  const bits = [];
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let n = 0; n < size; n++) {
      const y = up ? size - 1 - n : n;
      for (const x of [col, col - 1]) if (!isFunction(x, y, version)) bits.push(qr.get(x, y) !== mask(y, x) ? 1 : 0);
    }
    up = !up;
  }
  const total = Math.floor(bits.length / 8);
  assert.ok(bits.slice(total * 8).every((b) => b === 0), 'remainder bits');
  const words = Array.from({ length: total }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));

  const count = Number(BLOCKS[level].split(' ')[version - 1]);
  const dataTotal = CAPACITY[level][version - 1] + (version < 10 ? 2 : 3);
  const ecLen = (total - dataTotal) / count;
  assert.ok(Number.isInteger(ecLen), 'equal check length in every block');
  const lengths = Array.from({ length: count }, (_, i) => Math.floor((dataTotal + i) / count));
  const blocks = lengths.map(() => []);
  let at = 0;
  for (let i = 0; i < lengths.at(-1); i++) blocks.forEach((block, b) => { if (i < lengths[b]) block.push(words[at++]); });
  for (let i = 0; i < ecLen; i++) blocks.forEach((block) => block.push(words[at++]));
  assert.equal(at, total);
  for (const block of blocks) {
    for (let i = 0; i < ecLen; i++) assert.equal(block.reduce((sum, w) => TIMES[i][sum] ^ w, 0), 0, 'Reed-Solomon syndrome');
  }

  const data = blocks.flatMap((block, b) => block.slice(0, lengths[b]));
  const stream = data.map((w) => w.toString(2).padStart(8, '0')).join('');
  let pos = 0;
  const take = (n) => parseInt(stream.slice(pos, pos += n), 2);
  assert.equal(take(4), 0b0100, 'byte mode');
  const bytes = Uint8Array.from({ length: take(version < 10 ? 8 : 16) }, () => take(8));
  assert.equal(take(4), 0, 'terminator');
  assert.equal(pos % 8, 0);
  data.slice(pos / 8).forEach((w, i) => assert.equal(w, i % 2 ? 0x11 : 0xec, 'padding'));
  return { version, level, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
}

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const sample = (length, seed = length + 1) => Array.from({ length }, () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return CHARS[(seed >> 16) & 63];
}).join('');

function roundTrip(text, ecc) {
  const qr = qrMatrix(text, { ecc });
  assert.deepEqual(decode(qr), { version: qr.version, level: qr.ecc, text });
  return qr;
}

test('finder, separator, timing and alignment patterns', () => {
  const FINDER = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  const ALIGNMENT = ['11111', '10001', '10101', '10001', '11111'];
  const area = (qr, x, y, w, h = w) => Array.from({ length: h }, (_, j) => Array.from({ length: w }, (__, i) => +qr.get(x + i, y + j)).join(''));
  for (let version = 1; version <= 40; version++) {
    const qr = qrMatrix(sample(CAPACITY.L[version - 1]), { ecc: 'L' });
    const s = qr.size;
    assert.equal(qr.version, version);
    assert.equal(s, 17 + 4 * version);
    for (const [x, y] of [[0, 0], [s - 7, 0], [0, s - 7]]) assert.deepEqual(area(qr, x, y, 7), FINDER);
    for (const [x, y] of [[0, 7], [s - 8, 7], [0, s - 8]]) assert.deepEqual(area(qr, x, y, 8, 1), ['00000000']);
    for (const [x, y] of [[7, 0], [s - 8, 0], [7, s - 8]]) assert.deepEqual(area(qr, x, y, 1, 8), Array(8).fill('0'));
    for (let i = 8; i < s - 8; i++) assert.deepEqual([qr.get(i, 6), qr.get(6, i)], [i % 2 === 0, i % 2 === 0]);
    assert.equal(qr.get(8, s - 8), true);
    const centres = ALIGN[version - 1];
    for (const x of centres) {
      for (const y of centres) {
        if ((x === 6 && (y === 6 || y === s - 7)) || (y === 6 && x === s - 7)) continue;
        assert.deepEqual(area(qr, x - 2, y - 2, 5), ALIGNMENT, `alignment ${x},${y} in version ${version}`);
      }
    }
  }
});

test('outside the symbol is light', () => {
  const qr = qrMatrix('x');
  assert.deepEqual([qr.get(-1, 0), qr.get(0, -1), qr.get(21, 0), qr.get(0, 21)], [false, false, false, false]);
});

test('format and version information are valid BCH codewords', () => {
  for (const ecc of LEVELS) {
    for (const [i, length] of CAPACITY[ecc].entries()) {
      const qr = qrMatrix(sample(length), { ecc });
      const [one, two] = formatInfo(qr);
      assert.equal(one, two);
      assert.equal(mod2(one, 0b10100110111), 0);
      assert.equal(FORMAT_LEVEL[one >> 13], ecc);
      if (i < 6) continue;
      const [left, right] = versionInfo(qr);
      assert.equal(left, right);
      assert.equal(mod2(left, 0b1111100100101), 0);
      assert.equal(left >> 12, i + 1);
    }
  }
  // Worked example in the standard: version 7 is 000111 110010010100.
  assert.equal(versionInfo(qrMatrix(sample(CAPACITY.L[6]), { ecc: 'L' }))[0], 0b000111110010010100);
});

test('capacity boundaries', () => {
  for (const ecc of LEVELS) {
    CAPACITY[ecc].forEach((max, i) => {
      assert.equal(qrMatrix('a'.repeat(max), { ecc }).version, i + 1);
      if (i < 39) assert.equal(qrMatrix('a'.repeat(max + 1), { ecc }).version, i + 2);
      else assert.throws(() => qrMatrix('a'.repeat(max + 1), { ecc }), RangeError);
    });
  }
});

test('automatic level: M to version 25, then L', () => {
  const pick = (length) => { const { version, ecc } = qrMatrix('a'.repeat(length)); return [version, ecc]; };
  assert.deepEqual(pick(0), [1, 'M']);
  assert.deepEqual(pick(14), [1, 'M']);
  assert.deepEqual(pick(15), [2, 'M']);
  assert.deepEqual(pick(997), [25, 'M']);
  assert.deepEqual(pick(998), [22, 'L']);
  assert.deepEqual(pick(2953), [40, 'L']);
});

test('too long or unknown level throws', () => {
  assert.throws(() => qrMatrix('a'.repeat(2954)), { name: 'RangeError', message: /too long.*2954 bytes.*2953/ });
  assert.throws(() => qrMatrix('क'.repeat(985)), RangeError); // 2,955 bytes in 985 characters
  assert.throws(() => qrMatrix('a', { ecc: 'X' }), RangeError);
});

test('decodes at every version and level', () => {
  for (const ecc of LEVELS) {
    for (let v = 1; v <= 40; v++) {
      const max = CAPACITY[ecc][v - 1];
      const min = v > 1 ? CAPACITY[ecc][v - 2] + 1 : 0;
      for (const length of new Set([min, (min + max) >> 1, max])) assert.equal(roundTrip(sample(length), ecc).version, v);
    }
  }
});

test('decodes UTF-8 text and links', () => {
  const phrases = ['नमस्ते दुनिया, यह एक फ़ॉर्म है। ', 'నమస్కారం ప్రపంచం, ఇది ఒక ఫారం. ', 'مرحبا بالعالم، هذا نموذج. ', 'é ü ñ 漢字 🙂 '];
  for (const phrase of phrases) {
    for (const times of [1, 4, 12]) for (const ecc of ['auto', ...LEVELS]) roundTrip(phrase.repeat(times), ecc);
  }
  for (const length of [40, 700, 1500, 2900]) roundTrip(`https://botform.app/f/#1${sample(length)}`);
});

test('all eight masks are reachable', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add((formatInfo(qrMatrix(sample(12, i + 1)))[0] >> 10) & 7);
  assert.equal(seen.size, 8);
});

test('SVG draws the same modules in one path', () => {
  const text = 'https://botform.app/';
  const qr = qrMatrix(text);
  const svg = qrSVG(text);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 33 33" shape-rendering="crispEdges"><rect [^>]*fill="#ffffff"\/><path [^>]*\/><\/svg>$/);
  assert.doesNotMatch(svg, /style/);
  const drawn = new Set();
  let runs = 0;
  for (const [, x, y, w, back] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
    assert.equal(w, back);
    runs++;
    for (let i = 0; i < +w; i++) drawn.add(`${+x + i - 4},${y - 4}`);
  }
  let expected = 0;
  let starts = 0;
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      assert.equal(drawn.has(`${x},${y}`), qr.get(x, y));
      expected += qr.get(x, y);
      starts += qr.get(x, y) && !qr.get(x - 1, y);
    }
  }
  assert.deepEqual([drawn.size, runs], [expected, starts]);
  assert.match(qrSVG(text, { quiet: 0, dark: '#000', light: '#eee', ecc: 'H' }), /viewBox="0 0 29 29".*fill="#eee".*fill="#000"/);
});

test('canvas uses whole-pixel modules and at least 1024px', () => {
  const draw = (text, options) => {
    const calls = [];
    const ctx = { fillRect: (...box) => calls.push([ctx.fillStyle, ...box]) };
    const canvas = { getContext: () => ctx };
    qrCanvas(text, canvas, options);
    return { canvas, calls };
  };
  for (const length of [5, 300, 2953]) {
    const { canvas, calls } = draw('a'.repeat(length));
    const side = qrMatrix('a'.repeat(length)).size + 8;
    assert.equal(canvas.width, canvas.height);
    assert.ok(canvas.width >= 1024 && canvas.width < 1024 + side);
    assert.equal(canvas.width % side, 0);
    assert.deepEqual(calls[0], ['#ffffff', 0, 0, canvas.width, canvas.width]);
    const px = canvas.width / side;
    assert.deepEqual(calls[1], ['#13262b', 4 * px, 4 * px, 7 * px, px]);
    assert.ok(calls.flat().every((n) => typeof n === 'string' || Number.isInteger(n)));
  }
  assert.equal(draw('a', { scale: 3, quiet: 2 }).canvas.width, 75);
});
