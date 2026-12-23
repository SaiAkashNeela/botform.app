// The Worker's rules, in plain Node. Storage, email and Turnstile are stand-ins; the counting is the real code on SQLite.
// What needs Cloudflare's own runtime (rewriting pages, routes) is in worker/checks/local.mjs.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { decode, encode, shortId } from '../src/js/codec.js';
import { sampleAnswers } from '../src/js/draft.js';
import { HIDDEN, isHidden, normalize } from '../src/js/schema.js';
import { THROWAWAY } from '../src/js/mailcheck.js';
import { send } from '../src/js/send.js';
import { answerEmail, readAnswers } from '../worker/src/answers.js';
import { handle } from '../worker/src/app.js';
import { findLink } from '../worker/src/links.js';
import { mailboxChecker } from '../worker/src/mailcheck.js';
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
    list: async ({ prefix, limit }) => ({ keys: [...kept.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name })) }),
  };
}

function storage() {
  let db = new DatabaseSync(':memory:');
  let alarm = null;
  return {
    sql: { exec: (query, ...values) => { const rows = db.prepare(query).all(...values); return { toArray: () => rows }; } },
    transactionSync: (work) => { db.exec('SAVEPOINT s'); try { const out = work(); db.exec('RELEASE s'); return out; } catch (e) { db.exec('ROLLBACK TO s'); throw e; } },
    getAlarm: async () => alarm,
    setAlarm: async (at) => { alarm = at; },
    deleteAll: async () => { alarm = null; db = new DatabaseSync(':memory:'); },
    tables: () => db.prepare('SELECT name FROM sqlite_master').all().filter(({ name }) => !name.startsWith('sqlite_')).length,
  };
}

let env;
let mailbox;
let hooked;
let hookReply;
let mail;
let person;
let mailError;
// What sendwire answers. It doesn't throw.
const SENT = { ok: true, messageId: '<1@mail.botform.app>' };
const refused = (code) => ({ ok: false, error: { code, message: 'no', retryable: false } });
const open = { limit: async () => ({ success: true }) };
const shut = { limit: async () => ({ success: false }) };

beforeEach(() => {
  mail = [];
  person = { success: true, hostname: 'botform.app', action: 'verify' };
  mailError = null;
  const tallies = {};
  mailbox = async () => '';
  hooked = [];
  hookReply = () => new Response('ok');
  env = {
    SITE, PAGES: '', TOKEN_SECRET: 'only for tests', TURNSTILE_SECRET: 'only for tests',
    LINKS: kv(), STATE: kv(), LINK_RATE: open, CODE_RATE: open, CHECK_RATE: open,
    METER: { getByName: (name) => {
      const tally = tallies[name] ??= new Tally(storage());
      return { take: async (...a) => tally.take(...a), has: async (...a) => tally.has(...a), begin: async (...a) => tally.begin(...a), finish: async (...a) => tally.finish(...a) };
    } },
    SENDWIRE: { send: async (m) => { if (mailError) return refused(mailError); mail.push(m); return SENT; } },
  };
  globalThis.fetch = async (url, init) => {
    if (!url.includes('turnstile')) {
      hooked.push({ url, ...init });
      return hookReply(url, init);
    }
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json(person);
  };
});

async function call(method, path, body, headers = {}) {
  const response = await handle(new Request(SITE + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', origin: SITE, 'cf-connecting-ip': '203.0.113.9', ...headers },
  }), env, { checkMailbox: (email) => mailbox(email) });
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
  const { list } = env.LINKS;
  env.LINKS.list = async (o) => { seen += 1; return seen < 3 ? { keys: [{ name: o.prefix }] } : list(o); };
  env.LINKS.get = async () => assert.fail('KV would remember that the id isn’t there');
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

test('one visitor gets 200 short links a day', async () => {
  const payload = await encode(form());
  const make = async (ip) => (await call('POST', '/api/links', { payload }, { 'cf-connecting-ip': ip })).status;
  const made = await Promise.all(Array.from({ length: 201 }, () => make('203.0.113.9')));
  assert.equal(made.filter((s) => s === 201).length, 200);
  assert.equal(made.filter((s) => s === 429).length, 1);
  assert.equal(env.LINKS.kept.size, 200);
  assert.equal(await make('203.0.113.10'), 201, 'someone else still can');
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

test('making links and codes slows down when asked too often', async () => {
  const labels = [];
  env.LINK_RATE = { limit: async ({ key }) => { labels.push(key); return { success: true }; } };
  await call('POST', '/api/links', {});
  assert.match(labels[0], /^[\w-]{22}$/, 'an address is never a label');
  for (const name of ['LINK_RATE', 'CODE_RATE', 'CHECK_RATE']) env[name] = shut;
  for (const path of ['/api/links', '/api/verify', '/api/confirm']) assert.equal((await call('POST', path, {})).status, 429, path);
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
  const same = async (a, b) => await visitor(env, a, 'd') === await visitor(env, b, 'd');
  assert.ok(await same('2001:db8:1:2:3::1', '2001:db8:1:2:ffff::9'));
  assert.ok(await same('2001:db8::a:b:c:d', '2001:db8::e:b:c:d'), 'one household, written short');
  assert.ok(await same('2001:db8::1', '2001:db8:0:0:9::1'));
  assert.ok(!await same('2001:db8:0:1::1', '2001:db8::1'));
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

test('a code is worth nothing for an address nobody asked about', async () => {
  const right = await code(env, OWNER, Date.now());
  const { status, body } = await call('POST', '/api/confirm', { email: OWNER, code: right });
  assert.deepEqual([status, body.error, body.sig], [403, 'code', undefined]);
  await call('POST', '/api/verify', { email: OWNER, turnstile: 't' });
  assert.equal((await call('POST', '/api/confirm', { email: OWNER, code: await code(env, OWNER, Date.now()) })).status, 200);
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

test('one visitor gets ten codes a day, and an address five guesses', async () => {
  const codes = [];
  for (let i = 0; i < 11; i += 1) codes.push((await call('POST', '/api/verify', { email: `a${i}@example.com`, turnstile: 't' })).status);
  assert.deepEqual(codes, [...Array(10).fill(200), 429]);
  assert.equal((await call('POST', '/api/verify', { email: OWNER, turnstile: 't' }, { 'cf-connecting-ip': '203.0.113.10' })).status, 200, 'someone else still can');
  const right = await code(env, OWNER, Date.now());
  const wrong = right === '000000' ? '111111' : '000000';
  const tries = [];
  for (let i = 0; i < 5; i += 1) tries.push((await call('POST', '/api/confirm', { email: OWNER, code: wrong })).status);
  assert.deepEqual(tries, [403, 403, 403, 403, 403]);
  assert.equal((await call('POST', '/api/confirm', { email: OWNER, code: right })).status, 429, 'even the right one, after that');
});

test('nobody’s inbox can be filled with codes, however many people ask', async () => {
  const ask = async (email, i) => (await call('POST', '/api/verify', { email, turnstile: 't' }, { 'cf-connecting-ip': `203.0.113.${i}` })).status;
  const codes = [];
  for (let i = 0; i < 7; i += 1) codes.push(await ask(OWNER, i));
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429, 429]);
  assert.equal(mail.length, 5);
  assert.equal(await ask('other@example.com', 9), 200);
});

test('no code goes to an address that fails the mailbox check', async () => {
  mailbox = async () => THROWAWAY;
  const { status, body } = await call('POST', '/api/verify', { email: 'x@mailinator.com', turnstile: 't' });
  assert.deepEqual([status, body.error, body.say], [400, 'address', 'Use a valid email — disposable addresses aren’t allowed.']);
  assert.equal(mail.length, 0);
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
  assert.ok(!JSON.stringify(m).includes(await ownerSig(env, OWNER)), 'a forwarded email can’t be used to send more');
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

// ── Webhooks through the Worker

const HOOK = 'https://hooks.acme-tools.com/in/abc?k=1';
const hookIt = async (to = HOOK, answers = ANSWERS, key = `key-${crypto.randomUUID()}`, more = {}) => call('POST', '/api/hook', { payload: await encode(form({ type: 'webhook', value: to })), answers, key, ...more });

test('a webhook gets the documented JSON, once', async () => {
  assert.deepEqual((await hookIt(HOOK, ANSWERS, 'one-receipt')).body, { ok: true });
  assert.deepEqual((await hookIt(HOOK, ANSWERS, 'one-receipt')).body, { ok: true, repeat: true });
  assert.equal(hooked.length, 1);
  const [{ url, method, headers, body, redirect }] = hooked;
  assert.deepEqual([url, method, headers['content-type'], redirect], [HOOK, 'POST', 'application/json', 'manual']);
  const { submitted_at: at, ...rest } = JSON.parse(body);
  assert.ok(Math.abs(Date.parse(at) - Date.now()) < 5000);
  assert.deepEqual(rest, {
    id: 'one-receipt', form: { title: 'Party' },
    answers: { Name: 'Ada', Email: 'ada@example.com', Guests: 2 },
    questions: [{ key: 'Name', text: 'Your name?', type: 'text' }, { key: 'Email', text: 'Your email?', type: 'email' }, { key: 'Guests', text: 'How many?', type: 'number' }],
  });
});

test('a webhook’s answers must fit its form, and only webhooks go this way', async () => {
  assert.equal((await hookIt(HOOK, { q1: 'Ada', x: 1 })).body.error, 'answers');
  assert.equal((await call('POST', '/api/hook', { payload: await encode(await mine()), answers: ANSWERS, key: 'some-key-1' })).body.error, 'form');
  assert.equal((await hookIt(HOOK, ANSWERS, 'some-key-1', { trap: 'x' })).status, 200);
  assert.equal((await hookIt(HOOK, { ...ANSWERS, q1: 'x'.repeat(140_000) })).status, 413);
  assert.equal(hooked.length, 0);
});

test('redirects are followed to public https addresses only', async () => {
  const go = (location, status = 307) => (url) => (url === HOOK ? new Response(null, { status, headers: { location } }) : new Response('ok'));
  hookReply = go('https://other.acme-tools.com/x');
  assert.equal((await hookIt()).status, 200);
  assert.equal(hooked[1].method, 'POST');
  hookReply = go('/done', 303);
  assert.equal((await hookIt()).status, 200);
  assert.deepEqual([hooked[3].url, hooked[3].method, hooked[3].body], ['https://hooks.acme-tools.com/done', 'GET', undefined]);
  for (const bad of ['http://other.acme-tools.com/', 'https://127.0.0.1/', 'https://[::1]/', 'https://printer.local/', 'https://botform.app/api/hook', 'ftp://x.com/']) {
    hooked = [];
    hookReply = go(bad);
    assert.equal((await hookIt()).status, 502, bad);
    assert.equal(hooked.length, 1, bad);
  }
  hooked = [];
  hookReply = () => new Response(null, { status: 302, headers: { location: HOOK } });
  assert.equal((await hookIt()).status, 502);
  assert.equal(hooked.length, 4, 'and not for ever');
});

test('a webhook that says no, is gone, or never answers', async () => {
  const logs = [];
  const log = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    const say = async (reply) => { hookReply = reply; const { body } = await hookIt(); return body.error; };
    assert.equal(await say(() => new Response('secret detail', { status: 500 })), 'hook');
    assert.equal(await say(() => new Response('', { status: 410 })), 'gone');
    assert.equal(await say(() => new Response('', { status: 429 })), 'busy');
    assert.equal(await say(() => { throw new DOMException('slow', 'TimeoutError'); }), 'unsure');
    assert.equal(await say(() => { throw new TypeError(`failed ${HOOK}`); }), 'hook');
  } finally { console.log = log; }
  assert.deepEqual(logs, ['webhook refused 500', 'webhook refused 410', 'webhook refused 429', 'webhook failed TimeoutError', 'webhook failed TypeError']);
});

// ── The mailbox check

const LISTS = { disposable: 'mailinator.com\n# note\n', role: 'hello\n', consumer: 'gmail.com\n' };
let library;
try { library = (await import('../worker/node_modules/@isan3/checkemail/dist/edge.js')).default; } catch { /* Run npm ci in worker/ to include these. */ }

test('the pinned library gives the scores the rule was built on', { skip: !library && 'run npm ci in worker/' }, async () => {
  const { MIN_SCORE, UNREACHABLE } = await import('../src/js/mailcheck.js');
  const dns = { resolveMx: async (d) => (d === 'nomail.com' ? [] : [{ priority: 1, exchange: 'mx.example.com' }]), resolveTxt: async () => [], domainExists: async () => true };
  const checkIt = mailboxChecker(library, LISTS, dns);
  assert.equal(await checkIt('x@mailinator.com'), THROWAWAY);
  assert.equal(await checkIt('x@nomail.com'), UNREACHABLE);
  for (const fine of ['ada@gmail.com', 'ada+forms@gmail.com', 'hello@company.com']) assert.equal(await checkIt(fine), '', fine);
  const validate = library.createValidator({ resolver: dns, lists: Object.fromEntries(Object.entries(LISTS).map(([k, v]) => [k, library.parseList(v)])) });
  assert.equal((await validate('ada+forms@gmail.com')).confidence.score, MIN_SCORE);
});

test('an address isn’t blamed when DNS is down', { skip: !library && 'run npm ci in worker/' }, async () => {
  const down = async () => { throw new Error('down'); };
  assert.equal(await mailboxChecker(library, LISTS, { resolveMx: down, resolveTxt: down, domainExists: async () => false })('ada@company.com'), '');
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

test('there is no limit of ours on answers', async () => {
  const f = await mine();
  const statuses = new Set();
  for (let i = 0; i < 400; i += 1) statuses.add((await sendIt(f)).status);
  assert.deepEqual([...statuses], [200]);
  assert.equal(mail.length, 400);
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../worker/', import.meta.url);
  const all = [readFileSync(new URL('wrangler.jsonc', dir), 'utf8'), ...readdirSync(new URL('src/', dir)).map((f) => readFileSync(new URL(`src/${f}`, dir), 'utf8'))].join('\n');
  assert.doesNotMatch(all, /_CAP|SEND_RATE|FORM_RATE/);
});

test('when Cloudflare won’t send, the person is told kindly and can try again', async () => {
  const f = await mine();
  mailError = 'E_DELIVERY_FAILED';
  assert.equal((await sendIt(f, ANSWERS, 'same-key-1')).body.error, 'owner');
  mailError = 'E_DAILY_LIMIT_EXCEEDED';
  const { status, body } = await sendIt(f, ANSWERS, 'same-key-1');
  assert.deepEqual([status, body.error], [503, 'later']);
  assert.match(body.say, /copy them/);
  mailError = null;
  assert.equal((await sendIt(f, ANSWERS, 'same-key-1')).status, 200);
});

test('a moment of sending too fast is waited out, and only that', async () => {
  const f = await mine();
  let calls = 0;
  let code = 'E_RATE_LIMIT_EXCEEDED';
  env.SENDWIRE.send = async (m) => { calls += 1; if (calls === 1) return refused(code); mail.push(m); return SENT; };
  assert.equal((await sendIt(f)).status, 200);
  assert.deepEqual([calls, mail.length], [2, 1]);
  for (code of ['E_DAILY_LIMIT_EXCEEDED', 'RATE_LIMITED']) {
    calls = 0;
    assert.equal((await sendIt(f)).status, 503);
    assert.equal(calls, 1);
  }
});

test('an address sendwire or Cloudflare won’t send to is the owner’s to fix, and isn’t tried again', async () => {
  const f = await mine();
  let calls = 0;
  for (const code of ['RECIPIENT_REJECTED', 'E_RECIPIENT_SUPPRESSED']) {
    calls = 0;
    env.SENDWIRE.send = async () => { calls += 1; return refused(code); };
    const answer = await sendIt(f);
    assert.deepEqual([answer.status, answer.body.error, calls], [502, 'owner', 1], code);
    const asked = await call('POST', '/api/verify', { email: OWNER, turnstile: 't' });
    assert.deepEqual([asked.status, asked.body.error, calls], [502, 'address', 2], code);
  }
});

test('if sendwire can’t be reached, the answer isn’t lost', async () => {
  const f = await mine();
  const { send: works } = env.SENDWIRE;
  env.SENDWIRE.send = async () => { throw new Error('no'); };
  const { status, body } = await sendIt(f, ANSWERS, 'same-key-1');
  assert.deepEqual([status, body.error], [503, 'later']);
  env.SENDWIRE.send = works;
  assert.equal((await sendIt(f, ANSWERS, 'same-key-1')).status, 200);
});

test('one unusual reply address doesn’t cost the answer', async () => {
  for (const code of ['E_VALIDATION_ERROR', 'INVALID_MESSAGE']) {
    mail = [];
    env.SENDWIRE.send = async (m) => { if (m.replyTo) return refused(code); mail.push(m); return SENT; };
    assert.equal((await sendIt(await mine())).status, 200);
    assert.equal(mail[0].replyTo, undefined);
    assert.doesNotMatch(mail[0].text + mail[0].html, /Reply to this email/);
  }
});

test('a stopped form or owner gets nothing', async () => {
  const f = await mine();
  await sendIt(f);
  const [, name, who] = /f=([\w-]{22})&o=([\w-]{43})/.exec(mail[0].headers['List-Unsubscribe']);
  await env.STATE.put(`stop:${who}:${name}`, '1');
  assert.equal((await sendIt(f)).body.error, 'stopped');
  assert.equal((await sendIt(await mine({ title: 'Another' }))).status, 200);
  await env.STATE.put(`stop:${who}:all`, '1');
  assert.equal((await sendIt(await mine({ title: 'Another' }))).body.error, 'stopped');
  await call('POST', '/api/verify', { email: OWNER, turnstile: 't' });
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
  const row = { label: 'l', limit: 1, until: 1000 };
  assert.equal(tally.take([row], 0), true);
  assert.equal(tally.take([row], 999), false);
  assert.equal(tally.take([{ ...row, until: 3000 }], 1000), true);
  assert.equal(tally.begin('a', 0), '');
  assert.equal(tally.begin('a', 30_000), 'busy');
  assert.equal(tally.begin('a', 61_000), '');
  tally.finish('a', true);
  assert.equal(tally.begin('a', 200_000), 'repeat');
  await new Promise(setImmediate);
  assert.notEqual(await kept.getAlarm(), null);
  tally.take([{ ...row, until: 1e13 }], 200_000);
  await tally.sweep(1e12);
  assert.equal(kept.tables(), 2, 'something is left, so it stays');
  assert.notEqual(await kept.getAlarm(), null);
  await tally.sweep(1e13);
  assert.equal(kept.tables(), 0, 'nothing is left, so nothing is kept');
  assert.equal(await kept.getAlarm(), null);
  assert.equal(tally.begin('a', 1e13), '', 'and it starts afresh');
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

test('a refusal puts copying first, and a lost reply says it’s unsure', async () => {
  const reply = async () => Response.json({ error: 'later', say: 'Not now.' }, { status: 503 });
  assert.deepEqual(await send(form(HIDDEN), ANSWERS, { id: 'key-1234', source: { id: 'abc1234' } }, reply), { status: 'failed', code: 'later', final: true, note: 'Not now.' });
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
