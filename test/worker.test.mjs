// The Worker's rules, in plain Node. Storage, email and Turnstile are stand-ins; the counting is the real code on SQLite.
// What needs Cloudflare's own runtime (rewriting pages, routes) is in worker/checks/local.mjs.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { decode, encode, shortId } from '../src/js/codec.js';
import { sampleAnswers } from '../src/js/draft.js';
import { HIDDEN, isHidden, normalize } from '../src/js/schema.js';
import { send } from '../src/js/send.js';
import { answerEmail, readAnswers } from '../worker/src/answers.js';
import { handle } from '../worker/src/app.js';
import { findLink } from '../worker/src/links.js';
import { Tally } from '../worker/src/tally.js';
import { code, codeMatches, ownerSig, randomId, stopToken, visitor } from '../worker/src/tokens.js';

const SITE = 'https://botform.app';
const OWNER = 'owner@example.com';
const MINUTE = 60_000;

function kv() {
  const kept = new Map();
  return {
    kept,
    get: async (k) => kept.get(k)?.value ?? null,
    getWithMetadata: async (k) => ({ value: kept.get(k)?.value ?? null, metadata: kept.get(k)?.metadata ?? null }),
    put: async (k, value, { metadata } = {}) => { kept.set(k, { value, metadata }); },
    delete: async (k) => { kept.delete(k); },
  };
}

function storage() {
  const db = new DatabaseSync(':memory:');
  let alarm = null;
  return {
    sql: { exec: (query, ...values) => { const rows = db.prepare(query).all(...values); return { toArray: () => rows }; } },
    transactionSync: (work) => { db.exec('SAVEPOINT s'); try { const out = work(); db.exec('RELEASE s'); return out; } catch (e) { db.exec('ROLLBACK TO s'); throw e; } },
    getAlarm: async () => alarm,
    setAlarm: async (at) => { alarm = at; },
  };
}

let env;
let mail;
let person;
let mailError;
const open = { limit: async () => ({ success: true }) };
const shut = { limit: async () => ({ success: false }) };

beforeEach(() => {
  mail = [];
  person = { success: true, hostname: 'botform.app', action: 'verify' };
  mailError = null;
  const tally = new Tally(storage());
  env = {
    SITE, PAGES: '', DAILY_CAP: '300', OWNER_CAP: '100', TOKEN_SECRET: 'only for tests', TURNSTILE_SECRET: 'only for tests',
    LINKS: kv(), STATE: kv(), LINK_RATE: open, CODE_RATE: open, CHECK_RATE: open, SEND_RATE: open, FORM_RATE: open,
    METER: { getByName: () => ({ take: async (...a) => tally.take(...a), begin: async (...a) => tally.begin(...a), finish: async (...a) => tally.finish(...a) }) },
    EMAIL: { send: async (m) => { if (mailError) throw Object.assign(new Error('no'), { code: mailError }); mail.push(m); } },
  };
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json(person);
  };
});

async function call(method, path, body, headers = {}) {
  const response = await handle(new Request(SITE + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', origin: SITE, 'cf-connecting-ip': '203.0.113.9', ...headers },
  }), env);
  return { status: response.status, headers: response.headers, body: await response.json() };
}

const QS = [
  { id: 'q1', type: 'text', text: 'Your name?', key: 'Name' },
  { id: 'q2', type: 'email', text: 'Your email?', key: 'Email', required: false },
  { id: 'q3', type: 'number', text: 'How many?', key: 'Guests', required: false },
];
const ANSWERS = { q1: 'Ada', q2: 'ada@example.com', q3: 2 };
const form = (to = { type: 'none', value: '' }, more = {}) => normalize({ v: 1, title: 'Party', bot: { name: 'Pip', face: 'pip', color: 'viridian' }, hello: '', bye: '', to, qs: QS, ...more });
const mine = async (more) => form({ type: 'email', value: OWNER, sig: await ownerSig(env, OWNER) }, more);
const sendIt = async (f, answers = ANSWERS, key = `key-${crypto.randomUUID()}`, more = {}) => call('POST', '/api/send', { payload: await encode(f), answers, key, ...more });

// ── Links

test('a short link stores the form exactly as the site’s own codec writes it', async () => {
  const payload = await encode(form());
  const { status, body } = await call('POST', '/api/links', { payload });
  assert.equal(status, 201);
  assert.match(body.id, /^[A-Za-z0-9]{7}$/);
  assert.equal(shortId(`${SITE}/f/${body.id}`), body.id);
  assert.deepEqual((await findLink(env, body.id)).form, await decode(payload));
  assert.doesNotMatch(JSON.stringify([...env.LINKS.kept]), new RegExp(body.deleteKey), 'only a hash of the key is kept');
});

test('a taken id is never overwritten', async () => {
  const put = env.LINKS.put;
  let seen = 0;
  const get = env.LINKS.get;
  env.LINKS.get = async (k) => { seen += 1; return seen < 3 ? 'taken' : get(k); };
  env.LINKS.put = async (k, ...rest) => { assert.equal(seen, 3); return put(k, ...rest); };
  assert.equal((await call('POST', '/api/links', { payload: await encode(form()) })).status, 201);
});

test('links refuse junk, oversized forms, unfinished forms and unproven addresses', async () => {
  const say = async (payload) => { const r = await call('POST', '/api/links', { payload }); return [r.status, r.body.error]; };
  assert.deepEqual(await say('1nonsense'), [400, 'form']);
  assert.deepEqual(await say(7), [400, 'form']);
  assert.deepEqual(await say('1'.repeat(16 * 1024 + 1)), [413, 'size']);
  assert.deepEqual(await say('1'.repeat(40_000)), [413, 'size']);
  assert.deepEqual(await say(await encode(form(undefined, { qs: [] }))), [400, 'form']);
  assert.deepEqual(await say(await encode(form({ type: 'email', value: OWNER }))), [403, 'email']);
  assert.deepEqual(await say(await encode(form({ type: 'email', value: OWNER, sig: 'A'.repeat(43) }))), [403, 'email']);
  assert.equal(env.LINKS.kept.size, 0);
  assert.equal((await call('POST', '/api/links', { payload: await encode(await mine()) })).status, 201);
});

test('only the key from creation deletes a link', async () => {
  const { body: { id, deleteKey } } = await call('POST', '/api/links', { payload: await encode(form()) });
  assert.equal((await call('DELETE', `/api/links/${id}`, { deleteKey: 'wrong' })).status, 403);
  assert.equal((await call('DELETE', `/api/links/${id}`, {})).status, 403);
  assert.equal((await call('DELETE', `/api/links/${id}`, { deleteKey })).status, 200);
  assert.equal(await findLink(env, id), null);
  assert.equal((await call('DELETE', `/api/links/${id}`, { deleteKey })).body.gone, true);
});

test('ids are base62 and evenly spread', () => {
  const counts = {};
  for (const c of Array.from({ length: 100 }, () => randomId(620)).join('')) counts[c] = (counts[c] ?? 0) + 1;
  assert.equal(Object.keys(counts).length, 62);
  assert.ok(Math.max(...Object.values(counts)) < 1250 && Math.min(...Object.values(counts)) > 750);
});

test('the API is for botform.app only', async () => {
  const payload = await encode(form());
  assert.equal((await call('POST', '/api/links', { payload }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('POST', '/api/links', { payload }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await call('POST', '/api/links', { payload }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('POST', '/api/nothing', {})).status, 404);
  assert.equal((await call('POST', '/api/constructor', {})).status, 404);
  assert.equal((await call('PUT', '/api/links', {})).status, 405);
  const { headers } = await call('POST', '/api/links', { payload });
  assert.equal(headers.get('access-control-allow-origin'), null);
});

test('every route slows down when asked too often', async () => {
  const labels = [];
  env.LINK_RATE = { limit: async ({ key }) => { labels.push(key); return { success: true }; } };
  await call('POST', '/api/links', {});
  assert.match(labels[0], /^[\w-]{22}$/, 'an address is never a label');
  for (const name of ['LINK_RATE', 'CODE_RATE', 'CHECK_RATE', 'SEND_RATE']) env[name] = shut;
  for (const path of ['/api/links', '/api/verify', '/api/confirm', '/api/send']) assert.equal((await call('POST', path, {})).status, 429, path);
});

// ── Confirming an address

test('a code works in its own quarter hour and the next, for that address only', async () => {
  const now = Date.UTC(2026, 11, 23, 12, 1);
  const six = await code(env, OWNER, now);
  assert.match(six, /^\d{6}$/);
  assert.equal(await codeMatches(env, ' Owner@Example.com ', six, now), true);
  assert.equal(await codeMatches(env, OWNER, six, now + 15 * MINUTE), true);
  assert.equal(await codeMatches(env, OWNER, six, now + 30 * MINUTE), false);
  assert.equal(await codeMatches(env, 'other@example.com', six, now), false);
  assert.equal(await codeMatches({ TOKEN_SECRET: 'another' }, OWNER, six, now), false);
  assert.equal(await codeMatches(env, OWNER, '', now), false);
});

test('signatures differ by address, purpose and secret, and need a secret', async () => {
  const sig = await ownerSig(env, OWNER);
  assert.match(sig, /^[\w-]{43}$/);
  assert.equal(await ownerSig(env, 'OWNER@example.com'), sig);
  const others = [await ownerSig(env, 'other@example.com'), await ownerSig({ TOKEN_SECRET: 'x' }, OWNER), await stopToken(env, sig, 'form'), await stopToken(env, sig, 'form2')];
  assert.equal(new Set([sig, ...others]).size, 5);
  await assert.rejects(ownerSig({}, OWNER), /TOKEN_SECRET/);
});

test('visitors are counted without keeping their address', async () => {
  const label = await visitor(env, '203.0.113.9', '2026-12-23');
  assert.doesNotMatch(label, /203/);
  assert.notEqual(label, await visitor(env, '203.0.113.9', '2026-12-24'));
  assert.equal(await visitor(env, '2001:db8:1:2:3::1', 'd'), await visitor(env, '2001:db8:1:2:ffff::9', 'd'));
});

test('verify, then confirm, gives a signature the form can carry', async () => {
  assert.equal((await call('POST', '/api/verify', { email: 'Owner@Example.com', turnstile: 't' })).status, 200);
  assert.equal(mail[0].to, OWNER);
  assert.deepEqual(mail[0].from, { email: 'forms@mail.botform.app', name: 'BotForm' });
  const six = /^Your BotForm code: (\d{6})$/.exec(mail[0].subject)[1];
  assert.match(mail[0].text, new RegExp(six));
  const { body } = await call('POST', '/api/confirm', { email: OWNER, code: `${six.slice(0, 3)} ${six.slice(3)}` });
  assert.equal(body.sig, await ownerSig(env, OWNER));
  const carried = await decode(await encode(form({ type: 'email', value: OWNER, sig: body.sig })));
  assert.equal(carried.to.sig, body.sig);
});

test('no code goes out unless Turnstile says it’s a person on this site', async () => {
  for (const wrong of [{ success: false }, { success: true, hostname: 'evil.example', action: 'verify' }, { success: true, hostname: 'botform.app', action: 'other' }]) {
    person = wrong;
    assert.equal((await call('POST', '/api/verify', { email: OWNER, turnstile: 't' })).status, 403);
  }
  person = { success: true, hostname: 'botform.app', action: 'verify' };
  assert.equal((await call('POST', '/api/verify', { email: OWNER })).status, 403);
  assert.equal((await call('POST', '/api/verify', { email: 'nope', turnstile: 't' })).status, 400);
  assert.equal(mail.length, 0);
});

test('an address gets three codes in a quarter hour and five guesses', async () => {
  const codes = [];
  for (let i = 0; i < 4; i += 1) codes.push((await call('POST', '/api/verify', { email: OWNER, turnstile: 't' })).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
  const right = await code(env, OWNER, Date.now());
  const wrong = right === '000000' ? '111111' : '000000';
  const tries = [];
  for (let i = 0; i < 5; i += 1) tries.push((await call('POST', '/api/confirm', { email: OWNER, code: wrong })).status);
  assert.deepEqual(tries, [403, 403, 403, 403, 403]);
  assert.equal((await call('POST', '/api/confirm', { email: OWNER, code: right })).status, 429, 'even the right one, after that');
});

test('codes can’t use up the day’s email', async () => {
  env.DAILY_CAP = '6';
  const statuses = [];
  for (const who of ['a', 'b', 'c']) statuses.push((await call('POST', '/api/verify', { email: `${who}@example.com`, turnstile: 't' })).status);
  assert.deepEqual(statuses, [200, 200, 503]);
  assert.equal((await sendIt(await mine())).status, 200);
});

// ── Sending answers

test('answers reach the owner once, with a reply address and a way to stop', async () => {
  const f = await mine();
  const key = 'one-receipt';
  assert.deepEqual((await sendIt(f, ANSWERS, key)).body, { ok: true });
  assert.deepEqual((await sendIt(f, ANSWERS, key)).body, { ok: true, repeat: true });
  assert.equal(mail.length, 1);
  const [m] = mail;
  assert.equal(m.to, OWNER);
  assert.equal(m.subject, 'New answer: Party');
  assert.equal(m.replyTo, 'ada@example.com');
  assert.match(m.text, /Name:\nAda/);
  assert.match(m.headers['List-Unsubscribe'], /^<https:\/\/botform\.app\/api\/stop\?f=[\w-]{22}&o=[\w-]{43}&t=[\w-]{43}>$/);
  assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(m.text.includes('Stop emails from this form: https://botform.app/api/stop?'));
});

test('a short link sends with only its id', async () => {
  const { body: { id } } = await call('POST', '/api/links', { payload: await encode(await mine()) });
  assert.equal((await call('POST', '/api/send', { id, answers: ANSWERS, key: 'some-key-1' })).status, 200);
  assert.ok(mail[0].text.includes(`${SITE}/f/${id}`));
  assert.equal((await call('POST', '/api/send', { id: 'aaaaaaa', answers: ANSWERS, key: 'some-key-1' })).body.error, 'gone');
});

test('nobody can be emailed without proof', async () => {
  for (const to of [{ type: 'email', value: OWNER }, { type: 'email', value: 'victim@example.com', sig: await ownerSig(env, OWNER) }, HIDDEN, { type: 'none', value: '' }]) {
    assert.equal((await sendIt(form(to))).body.error, 'sig');
  }
  assert.equal(mail.length, 0);
});

test('answers must fit the form', async () => {
  const f = await mine();
  for (const bad of [null, [], 'x', {}, { q1: 'Ada' }, { ...ANSWERS, extra: 'x' }, { ...ANSWERS, q2: 'not an email' }, { ...ANSWERS, q3: { n: 1 } }, { ...ANSWERS, q1: '' }, { ...ANSWERS, q1: ['Ada'] }]) {
    assert.equal((await sendIt(f, bad)).body.error, 'answers', JSON.stringify(bad));
  }
  assert.equal((await sendIt(f, ANSWERS, 'x')).status, 400);
  assert.equal((await sendIt(f, { ...ANSWERS, q1: 'x'.repeat(95_000) })).status, 413);
  assert.equal(mail.length, 0);
  assert.equal((await sendIt(f, { q1: 'Ada', q2: null, q3: null })).status, 200, 'optional ones can be skipped');
});

test('answers over the total are refused even when each one fits', () => {
  const f = form(undefined, { qs: Array.from({ length: 12 }, (_, i) => ({ id: `q${i}`, type: 'long', text: 'Tell us', key: `K${i}` })) });
  const all = (n) => Object.fromEntries(f.qs.map((q) => [q.id, 'x'.repeat(n)]));
  assert.ok(readAnswers(f, all(1500)));
  assert.equal(readAnswers(f, all(1900)), null);
});

test('a path the chat never took is refused', async () => {
  const f = form(undefined, { qs: [
    { id: 'a', type: 'choice', text: 'Coming?', key: 'Coming', options: ['Yes', 'No'], rules: [{ op: 'is', value: 'No', to: 'end' }] },
    { id: 'b', type: 'text', text: 'Bringing?', key: 'Bringing' },
  ] });
  assert.ok(readAnswers(f, { a: 'No' }));
  assert.ok(readAnswers(f, { a: 'Yes', b: 'Cake' }));
  assert.equal(readAnswers(f, { a: 'No', b: 'Cake' }), null);
  assert.equal(readAnswers(f, { a: 'Yes' }), null);
  assert.equal(readAnswers(f, { a: 'Maybe' }), null);
});

test('the builder’s test answers fit every kind of form', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../src/templates/', import.meta.url);
  for (const file of readdirSync(dir)) {
    const f = normalize(JSON.parse(readFileSync(new URL(file, dir), 'utf8')).form);
    assert.ok(readAnswers(f, sampleAnswers(f)), file);
  }
});

test('a filled honeypot looks sent but isn’t', async () => {
  assert.equal((await sendIt(await mine(), ANSWERS, 'some-key-1', { trap: 'x' })).status, 200);
  assert.equal(mail.length, 0);
});

test('caps: per owner, then for everyone, and a failed send gives its place back', async () => {
  env.OWNER_CAP = '2';
  const f = await mine();
  mailError = 'E_DELIVERY_FAILED';
  assert.equal((await sendIt(f)).body.error, 'owner');
  mailError = 'E_DAILY_LIMIT_EXCEEDED';
  assert.equal((await sendIt(f)).body.error, 'later');
  mailError = null;
  assert.deepEqual([(await sendIt(f)).status, (await sendIt(f)).status], [200, 200]);
  const { status, body } = await sendIt(f);
  assert.deepEqual([status, body.error], [503, 'later']);
  assert.match(body.say, /copy them/);

  env.DAILY_CAP = '3';
  const other = form({ type: 'email', value: 'two@example.com', sig: await ownerSig(env, 'two@example.com') });
  assert.deepEqual([(await sendIt(other)).status, (await sendIt(other)).status], [200, 503]);
  assert.equal(mail.length, 3);
});

test('DAILY_CAP of 0 turns email off, and an empty one means the default', async () => {
  env.DAILY_CAP = '0';
  assert.equal((await sendIt(await mine())).status, 503);
  env.DAILY_CAP = '';
  assert.equal((await sendIt(await mine())).status, 200);
});

test('one unusual reply address doesn’t cost the answer', async () => {
  env.EMAIL.send = async (m) => { if (m.replyTo) throw Object.assign(new Error('no'), { code: 'E_VALIDATION_ERROR' }); mail.push(m); };
  assert.equal((await sendIt(await mine())).status, 200);
  assert.equal(mail[0].replyTo, undefined);
});

test('a stopped form or owner gets nothing', async () => {
  const f = await mine();
  await sendIt(f);
  const [, name, sig] = /f=([\w-]{22})&o=([\w-]{43})/.exec(mail[0].headers['List-Unsubscribe']);
  await env.STATE.put(`stop:${sig}:${name}`, '1');
  assert.equal((await sendIt(f)).body.error, 'stopped');
  assert.equal((await sendIt(await mine({ title: 'Another' }))).status, 200);
  await env.STATE.put(`stop:${sig}:all`, '1');
  assert.equal((await sendIt(await mine({ title: 'Another' }))).body.error, 'stopped');
  await call('POST', '/api/confirm', { email: OWNER, code: await code(env, OWNER, Date.now()) });
  assert.equal((await sendIt(await mine({ title: 'Another' }))).status, 200, 'confirming again undoes stop-all');
});

test('nothing anyone typed becomes markup, a header or a log line', async () => {
  const logs = [];
  const log = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  const nasty = '<img src=x onerror=alert(1)>"\'&';
  try {
    const f = await mine({ title: `Hi ${nasty}\r\nBcc: x@example.com` });
    await sendIt(f, { ...ANSWERS, q1: nasty });
    mailError = 'E_INTERNAL_SERVER_ERROR';
    await sendIt(f, { ...ANSWERS, q1: nasty });
  } finally { console.log = log; }
  const [m] = mail;
  assert.doesNotMatch(m.html, /<img/);
  assert.ok(m.html.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;'));
  assert.doesNotMatch(m.subject, /[\r\n]/);
  assert.deepEqual(logs, ['answer email failed E_INTERNAL_SERVER_ERROR']);
});

test('a form link too long for an email is left out', () => {
  const { text, html } = answerEmail(form(), ANSWERS, { link: '', stop: 'https://botform.app/api/stop' });
  assert.doesNotMatch(text + html, /The form:|Open the form/);
});

// ── Counting

test('the tally forgets on time, and a stuck send can be tried again', async () => {
  const kept = storage();
  const tally = new Tally(kept);
  const row = { name: 'x', label: 'l', limit: 1, until: 1000 };
  assert.equal(tally.take([row], 0), '');
  assert.equal(tally.take([row], 999), 'x');
  assert.equal(tally.take([{ ...row, until: 3000 }], 1000), '');
  const many = [{ name: 's', label: 's', limit: 9, until: 1e12 }];
  assert.equal(tally.begin('a', many, 0), '');
  assert.equal(tally.begin('a', many, 30_000), 'busy');
  assert.equal(tally.begin('a', many, 61_000), '');
  tally.finish('a', true);
  assert.equal(tally.begin('a', many, 200_000), 'repeat');
  await new Promise(setImmediate);
  assert.notEqual(await kept.getAlarm(), null);
  await tally.sweep(1e13);
  assert.equal(tally.begin('a', many, 1e13), '', 'swept away');
});

// ── The browser's half

test('the form page sends an id or its state, never the answers’ address', async () => {
  const calls = [];
  const fetcher = async (url, options) => { calls.push([url, JSON.parse(options.body)]); return Response.json({ ok: true }); };
  const f = form(HIDDEN);
  assert.ok(isHidden(f.to));
  assert.equal((await send(f, ANSWERS, { id: 'key-1234', source: { id: 'abc1234' } }, fetcher)).status, 'sent');
  assert.deepEqual(calls, [['/api/send', { id: 'abc1234', answers: ANSWERS, key: 'key-1234' }]]);
});

test('the builder’s test answer goes through whatever its questions were called', async () => {
  const draft = await mine({ qs: QS.map((q, i) => ({ ...q, id: `draft${i}` })) });
  const payload = await encode(draft);
  assert.equal((await call('POST', '/api/send', { payload, answers: sampleAnswers(await decode(payload)), key: 'test-1234' })).status, 200);
});

test('a cap puts copying first, and a lost reply says it’s unsure', async () => {
  const reply = async () => Response.json({ error: 'later', say: 'Not now.' }, { status: 503 });
  assert.deepEqual(await send(form(HIDDEN), ANSWERS, { id: 'key-1234', source: { id: 'abc1234' } }, reply), { status: 'failed', final: true, note: 'Not now.' });
  const lost = await send(form(HIDDEN), ANSWERS, { id: 'key-1234', source: { id: 'abc1234' } }, async () => { throw new TypeError('x'); });
  assert.equal(lost.unsure, true);
});

test('links from before all this still open', async () => {
  const old = await encode(form({ type: 'email', value: OWNER }));
  const { stateFrom } = await import('../src/js/codec.js');
  assert.equal(shortId(`${SITE}/f/#${old}`), '');
  const f = await decode(stateFrom(`${SITE}/f/#${old}`));
  assert.deepEqual(f.to, { type: 'email', value: OWNER });
});
