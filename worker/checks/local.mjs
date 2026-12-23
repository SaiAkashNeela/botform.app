// Checks the Worker inside Cloudflare's own runtime. Needs the site and the Worker running on this machine (see the README):
//   node worker/checks/local.mjs http://127.0.0.1:8797 local-only
import assert from 'node:assert/strict';
import { decode, encode } from '../../src/js/codec.js';
import { isHidden, normalize } from '../../src/js/schema.js';
import { nameOf } from '../src/sends.js';
import { code, ownerId, ownerSig, stopToken } from '../src/tokens.js';

const [BASE = 'http://127.0.0.1:8797', TOKEN_SECRET = 'local-only'] = process.argv.slice(2);
const env = { TOKEN_SECRET };
const run = Math.random().toString(36).slice(2, 8);
const owner = `owner-${run}@example.com`;
let done = 0;

async function call(method, path, body, headers = {}) {
  const response = await fetch(BASE + path, { method, redirect: 'manual', body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', origin: BASE, ...headers } });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* A page. */ }
  return { status: response.status, headers: response.headers, text, json };
}
const ok = (what) => { done += 1; console.log(`ok ${done} ${what}`); };
const make = (to, title = `Tom & "Jo" <b>${run}</b>`) => normalize({
  v: 1, title, bot: { name: 'Pip', face: 'pip', color: 'viridian' }, to,
  qs: [{ id: 'q1', type: 'text', text: 'Name?', key: 'Name' }, { id: 'q2', type: 'email', text: 'Email?', key: 'Email' }],
});
const answers = { q1: 'Ada <script>', q2: 'ada@example.com' };
const stateIn = (html) => /data-state="([^"]+)"/.exec(html)[1];

const plain = await call('GET', '/f/');
assert.equal(plain.status, 200);
assert.match(plain.headers.get('content-security-policy'), /frame-ancestors \*/);
assert.doesNotMatch(plain.text, /data-state/);
ok('/f/ passes through with its headers, so old links work');

const { json: link, status: made } = await call('POST', '/api/links', { payload: await encode(make({ type: 'none', value: '' })) });
assert.equal(made, 201);
const page = await call('GET', `/f/${link.id}`);
assert.equal(page.status, 200);
assert.match(page.text, /<title>Form \| BotForm<\/title>/, 'analytics records titles, so they say nothing about the form');
assert.match(page.text, /property="og:title" content="Tom &amp; &quot;Jo&quot; <b>/);
assert.equal((await decode(stateIn(page.text))).qs.length, 2);
assert.match(page.text, /pilotfox\.app\/api\/s\.js/);
assert.equal(page.headers.get('x-robots-tag'), 'noindex');
assert.equal(page.headers.get('cache-control'), 'no-store');
assert.match(page.headers.get('content-security-policy'), /frame-ancestors \*/);
ok('a short link’s page carries the form, its name and a preview, all escaped');
assert.equal((await fetch(`${BASE}/f/${link.id}`, { method: 'HEAD' })).status, 200);
assert.equal((await call('GET', `/f/${link.id}/`)).status, 200);
ok('HEAD and a trailing slash work');

// These two look up real mail records, over DNS. Locally, the code is written to a file, not emailed.
const asker = `check-${run}@cloudflare.com`;
const verify = (email) => call('POST', '/api/verify', { email, turnstile: 'XXXX.DUMMY.TOKEN.XXXX' });
const [throwaway, real] = [await verify('someone@mailinator.com'), await verify(asker)];
assert.deepEqual([throwaway.status, throwaway.json.say], [400, 'Use a valid email — disposable addresses aren’t allowed.']);
assert.equal(real.status, 200, real.text);
ok('a disposable address gets no code, and a real one does');

const sig = await ownerSig(env, owner);
const confirm = async (email, given) => call('POST', '/api/confirm', { email, code: given ?? await code(env, email, Date.now()) });
assert.equal((await confirm(asker, '12')).status, 403);
assert.equal((await confirm(asker)).json.sig, await ownerSig(env, asker));
assert.equal((await confirm(owner)).status, 403, 'nobody asked for this one');
ok('a code that was asked for is traded for the signature');

const form = make({ type: 'email', value: owner, sig });
const { json: mailed } = await call('POST', '/api/links', { payload: await encode(form) });
const hidden = await call('GET', `/f/${mailed.id}`);
assert.ok(!hidden.text.includes(owner) && !hidden.text.includes(sig));
assert.ok(isHidden((await decode(stateIn(hidden.text))).to));
ok('the owner’s address isn’t in the page');

const key = `key-${run}`;
const send = (more) => call('POST', '/api/send', { id: mailed.id, answers, key, ...more });
assert.deepEqual((await send()).json, { ok: true });
assert.deepEqual((await send()).json, { ok: true, repeat: true });
assert.deepEqual((await send({ id: undefined, payload: await encode(form), key: `${key}-2` })).json, { ok: true });
assert.equal((await send({ answers: { q1: 'x' } })).json.error, 'answers');
ok('answers are emailed once, by id or by payload');

const hook = 'https://hooks.no-such-host-for-botform-checks.com/in/secret-path';
const { json: hooked } = await call('POST', '/api/links', { payload: await encode(make({ type: 'webhook', value: hook })) });
const relayed = await call('GET', `/f/${hooked.id}`);
assert.ok(isHidden((await decode(stateIn(relayed.text))).to) && !relayed.text.includes('secret-path'));
assert.equal((await call('POST', '/api/hook', { id: hooked.id, answers, key: `${key}-h` })).json.error, 'hook');
ok('a relayed webhook’s address isn’t in the page, and one that can’t be reached says so');

const name = await nameOf(await decode(await encode(form)));
const who = await ownerId(sig);
const stop = `/api/stop?f=${name}&o=${who}&t=${await stopToken(env, who, name)}`;
const ask = await call('GET', stop);
assert.equal(ask.status, 200);
assert.match(ask.text, /Stop emails from this form\?/);
assert.match(ask.headers.get('content-security-policy'), /form-action 'self'.*frame-ancestors 'none'/);
assert.equal(ask.headers.get('referrer-policy'), 'no-referrer');
assert.equal((await send({ key: `${key}-3` })).status, 200);
ok('opening the stop link changes nothing by itself');

const press = async (what) => (await fetch(BASE + stop, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: what })).text();
assert.match(await press('List-Unsubscribe=One-Click'), /Stopped/);
assert.equal((await send({ key: `${key}-4` })).json.error, 'stopped');
assert.match((await call('GET', stop)).text, /These emails are stopped[\s\S]*Turn them back on/);
assert.match(await press('do=undo'), /Emails are back on/);
assert.equal((await send({ key: `${key}-5` })).status, 200);
assert.match(await press(`do=all&x=${'x'.repeat(2000)}`), /too much to send at once/);
assert.match(await (await fetch(`${BASE}/api/stop`, { method: 'POST', body: new URLSearchParams([...new URL(BASE + stop).searchParams, ['do', 'form']]) })).text(), /Stopped/);
assert.match(await press('do=undo'), /Emails are back on/);
assert.equal((await fetch(`${BASE}/api/stop`, { method: 'POST', body: new URLSearchParams({ do: 'all' }) })).status, 400);
const oneClick = new FormData();
oneClick.set('List-Unsubscribe', 'One-Click');
assert.match(await (await fetch(BASE + stop, { method: 'POST', body: oneClick })).text(), /Stopped/);
assert.match(await press('do=undo'), /Emails are back on/);
assert.match(await press('do=all'), /No more BotForm emails/);
assert.equal((await send({ key: `${key}-6` })).json.error, 'stopped');
assert.equal((await call('GET', stop.replace(/t=./, (t) => (t === 't=A' ? 't=B' : 't=A')))).status, 400);
ok('one press stops it, undo starts it again, and a changed link does nothing');

assert.equal((await call('DELETE', `/api/links/${link.id}`, { deleteKey: 'no' })).status, 403);
assert.equal((await call('DELETE', `/api/links/${link.id}`, { deleteKey: link.deleteKey })).status, 200);
const gone = await call('GET', `/f/${link.id}`);
assert.equal(gone.status, 404);
assert.match(gone.text, /This form isn’t here/);
assert.match(gone.text, /name="robots" content="noindex"/);
assert.match(gone.headers.get('content-security-policy'), /frame-ancestors \*/);
assert.equal((await call('GET', '/f/nope')).status, 404);
ok('a deleted link is a 404 page in the site’s style');

assert.equal((await call('POST', '/api/links', {}, { origin: 'https://evil.example' })).status, 403);
assert.equal((await call('GET', '/api/links')).status, 405);
ok('other sites can’t use the API');
