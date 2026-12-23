import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { decode, encode, pack, stateFrom } from '../src/js/codec.js';
import { inflateRaw } from '../src/js/inflate.js';
import { checkDestination, normalize, problems, suggestKey, webUrl } from '../src/js/schema.js';

const ID = 'AKfycbx0123456789abcdefghijABCDEFGHIJ_-0123456789abcdefghijABCDEFGHIJ012';
const SHEET = `https://script.google.com/macros/s/${ID}/exec`;

const full = normalize({
  v: 1,
  title: 'Everything at once',
  bot: { name: 'Pip', face: 'pip', color: 'clay' },
  hello: 'Hello.\n\nA few questions.',
  bye: 'Thanks, {Name}.',
  redirect: 'https://example.com/thanks?from=form',
  to: { type: 'sheet', value: SHEET },
  qs: [
    { id: 'q1', type: 'text', text: 'Name?', key: 'Name', hint: 'First name is fine' },
    { id: 'q2', type: 'long', text: 'Tell me more', required: false },
    { id: 'q3', type: 'email', text: 'Email?' },
    { id: 'q4', type: 'phone', text: 'Phone?', required: false },
    { id: 'q5', type: 'number', text: 'How many?', min: 0, max: 12 },
    { id: 'q6', type: 'url', text: 'Website?' },
    { id: 'q7', type: 'choice', text: 'Pick', options: ['A', 'B'], other: true, rules: [{ op: 'is', value: 'A', to: 'q9' }, { op: 'any', to: 'end' }] },
    { id: 'q8', type: 'multi', text: 'Pick some', options: ['अ', 'అ', 'ع'] },
    { id: 'q9', type: 'yesno', text: 'OK?' },
    { id: 'q10', type: 'rating', text: 'Stars?', max: 7, low: 'Poor', high: 'Great' },
    { id: 'q11', type: 'nps', text: 'Recommend?' },
    { id: 'q12', type: 'date', text: 'When?' },
    { id: 'q13', type: 'say', text: 'మళ్ళీ కలుద్దాం · फिर मिलेंगे · إلى اللقاء' },
  ],
});

test('a form with every feature survives the trip through a link', async () => {
  const state = await encode(full);
  assert.match(state, /^1[\w-]+$/);
  assert.deepEqual(await decode(state), full);
  assert.deepEqual(await decode(`#${state}`), full);
});

test('works without CompressionStream', async () => {
  const packed = await encode(full);
  const { CompressionStream } = globalThis;
  try {
    delete globalThis.CompressionStream;
    const plain = await encode(full);
    assert.equal(plain[0], '0');
    assert.deepEqual(await decode(plain), full);
    assert.deepEqual(await decode(packed), full);
  } finally {
    globalThis.CompressionStream = CompressionStream;
  }
});

test('the small inflater agrees with zlib', () => {
  const samples = [Buffer.alloc(0), Buffer.from('a'), Buffer.from('abc'.repeat(5000)), randomBytes(70000), Buffer.from('नमस्ते '.repeat(300))];
  for (const sample of samples) {
    for (const level of [0, 1, 6, 9]) assert.deepEqual(Buffer.from(inflateRaw(deflateRawSync(sample, { level }))), sample);
  }
  assert.throws(() => inflateRaw(deflateRawSync(Buffer.alloc(9000)), 100), /Too long/);
  assert.throws(() => inflateRaw(new Uint8Array([1])));
});

test('damaged links fail with a readable message', async () => {
  const state = await encode(full);
  for (const broken of ['', '#', 'hello', '2abc', state.slice(0, 60), `1${'A'.repeat(50)}`, `0${btoa('{"a":1}').replace(/=/g, '')}`, `0${btoa('[1,2]').replace(/=/g, '')}`, '1' + 'a'.repeat(70000)]) {
    await assert.rejects(decode(broken), (error) => /link|form/i.test(error.message) && error.message.length < 80, `should refuse ${broken.slice(0, 20)}`);
  }
});

test('a decompression bomb is refused before it unpacks', async () => {
  const { DecompressionStream } = globalThis;
  // The browser's own unpacks far past any limit before the page can look, so it must not be used.
  globalThis.DecompressionStream = class { constructor() { assert.fail('unpacked without a limit'); } };
  try {
    const bomb = `1${deflateRawSync(Buffer.alloc(40_000_000)).toString('base64url')}`;
    assert.ok(bomb.length < 60_000);
    await assert.rejects(decode(bomb), /damaged/);
    assert.deepEqual(await decode(await encode(full)), full);
  } finally { globalThis.DecompressionStream = DecompressionStream; }
});

test('no short text can keep the decoder busy', async () => {
  const n = 50_000;
  const hostile = (dest, value) => {
    const row = pack(full);
    row[8] = dest;
    row[9] = value;
    return `1${deflateRawSync(JSON.stringify(row)).toString('base64url')}`;
  };
  const inputs = [`0${'='.repeat(n)}x`, hostile(1, `${'/'.repeat(n)}x`), hostile(4, `https://${'?'.repeat(n)}\nx`), hostile(2, `${'?'.repeat(n)}\nx`)];
  for (const [i, text] of inputs.entries()) {
    const from = performance.now();
    await decode(text).catch(() => {});
    assert.ok(performance.now() - from < 200, `input ${i} took ${Math.round(performance.now() - from)} ms`);
  }
  assert.deepEqual(await decode(`${await encode(full)}==`), full, 'padding is still fine');
});

test('copes with wrapped and percent-encoded links', async () => {
  const state = await encode(full);
  assert.deepEqual(await decode(`${state.slice(0, 40)}\n ${state.slice(40)}`), full);
  assert.deepEqual(await decode(state.replace(/-/g, '%2D')), full);
  assert.equal(stateFrom(`https://botform.app/f/#${state}`), state);
  assert.equal(stateFrom(`https://botform.app/build/#edit=${state}`), state);
  assert.equal(stateFrom('https://botform.app/f/'), '');
});

test('an unknown destination in a hand-made link is dropped, not trusted', () => {
  for (const to of [
    { type: 'sheet', value: 'https://evil.example/macros/s/x/exec' },
    { type: 'sheet', value: `https://script.google.com.evil.example/macros/s/${ID}/exec` },
    { type: 'discord', value: 'https://discord.com/api/users/@me' },
    { type: 'email', value: 'a@b.co?bcc=x@y.co' },
    { type: 'server', value: 'https://evil.example' },
  ]) assert.deepEqual(normalize({ ...full, to }).to, { type: 'none', value: '' }, to.value);
});

test('destination checks accept what people paste and explain what is wrong', () => {
  assert.deepEqual(checkDestination('sheet', ` ${SHEET}?usp=sharing `), { ok: true, value: SHEET });
  assert.equal(checkDestination('sheet', `https://script.google.com/a/macros/example.org/s/${ID}/exec`).ok, true);
  assert.match(checkDestination('sheet', SHEET.replace(/exec$/, 'dev')).why, /only works for you/);
  assert.match(checkDestination('sheet', 'https://docs.google.com/spreadsheets/d/abc/edit').why, /Sheet itself/);
  assert.match(checkDestination('sheet', 'https://script.google.com/home/projects/abc/edit').why, /script editor/);
  const hook = `https://discord.com/api/webhooks/123456789012345678/${'a'.repeat(68)}`;
  assert.deepEqual(checkDestination('discord', hook.replace('discord.com', 'discordapp.com')), { ok: true, value: hook });
  assert.equal(checkDestination('discord', 'https://discord.gg/abc').ok, false);
  assert.equal(checkDestination('email', 'me@example.com').ok, true);
});

test('normalize trims, bounds and repairs', () => {
  const f = normalize({
    v: 1,
    bot: { color: 'constructor', face: '<img>' },
    redirect: 'javascript:alert(1)',
    qs: [
      { type: 'text', text: 'A?', key: 'Same' },
      { type: 'text', text: 'B?', key: 'same' },
      { type: 'nonsense', text: 'gone' },
      { type: 'toString', text: 'gone' },
      { type: 'choice', text: 'C?', options: ['x', 'x', '', ' y '], rules: [{ op: 'is', value: 'x', to: 'q1' }, { op: 'is', value: 'x', to: 'nowhere' }] },
      ...Array.from({ length: 80 }, () => ({ type: 'text', text: 'more' })),
    ],
  });
  assert.deepEqual(f.bot, { name: 'Pip', face: 'pip', color: 'viridian' });
  assert.equal(f.redirect, '');
  assert.deepEqual(f.qs.slice(0, 2).map((q) => q.key), ['Same', 'same 2']);
  assert.deepEqual(f.qs[2].options, ['x', 'y']);
  assert.equal(f.qs[2].rules, undefined, 'backward and dangling jumps are removed');
  assert.equal(f.qs.length, 60);
  assert.throws(() => normalize(null));
  assert.throws(() => normalize({ v: 2, qs: [] }), /version/);
});

test('normalize is stable', () => assert.deepEqual(normalize(full), full));

test('column names come out short and sensible', () => {
  assert.equal(suggestKey('Hi! What’s your name?'), 'Name');
  assert.equal(suggestKey('What’s the best email for you?', 'email'), 'Email');
  assert.equal(suggestKey('How big is your team?', 'number'), 'Big team');
  assert.equal(suggestKey('Thanks, {Name}. Which day suits you?', 'date'), 'Day suits');
  assert.equal(suggestKey('మీ ఊరు ఏది?'), 'మీ ఊరు ఏది');
  assert.equal(suggestKey('', 'date'), 'Date');
});

test('problems separate blockers from warnings', () => {
  assert.deepEqual(problems(full), []);
  const f = normalize({ v: 1, qs: [{ type: 'choice', text: '' }, { type: 'number', text: 'n', min: 5, max: 1 }] });
  assert.deepEqual(problems(f).map((p) => p.level), ['stop', 'stop', 'stop', 'warn']);
  assert.equal(problems(normalize({ v: 1, qs: [{ type: 'say', text: 'hi' }] }))[0].level, 'stop');
});

test('webUrl only lets web addresses through', () => {
  assert.equal(webUrl('https://example.com'), 'https://example.com/');
  for (const bad of ['javascript:alert(1)', 'ftp://example.com', 'https://localhost', 'https://a:b@example.com', '']) assert.equal(webUrl(bad), '');
});
