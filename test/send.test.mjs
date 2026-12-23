import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalize } from '../src/js/schema.js';
import { answersText, discordBody, hookBody, mailtoHref, payload, send } from '../src/js/send.js';

const SHEET = `https://script.google.com/macros/s/${'A'.repeat(40)}/exec`;
const make = (type, value, qs) => normalize({
  v: 1, title: 'RSVP', to: { type, value },
  qs: qs ?? [{ type: 'text', text: 'Name?', key: 'Name' }, { type: 'say', text: 'Hi' }, { type: 'long', text: 'Note?', key: 'Note', required: false }],
});
const answers = { q1: 'Priya & Co', q3: 'Line one\nLine two' };
const reply = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('the Sheet request avoids a preflight and carries everything the script needs', async () => {
  let seen;
  const result = await send(make('sheet', SHEET), answers, { id: 'abc' }, async (url, init) => {
    seen = { url, ...init };
    return new Response('{"ok":true}');
  });
  assert.deepEqual(result, { status: 'sent', repeat: false });
  assert.equal(seen.url, SHEET);
  assert.match(seen.headers['Content-Type'], /^text\/plain/);
  assert.equal(seen.mode, undefined, 'readable, not no-cors');
  const body = JSON.parse(seen.body);
  assert.deepEqual(body.columns, ['Name', 'Note']);
  assert.deepEqual(body.answers, { Name: 'Priya & Co', Note: 'Line one\nLine two' });
  assert.equal(body.id, 'abc');
  assert.match(body.submittedAt, /^\d{4}-\d\d-\d\dT.*Z$/);
  assert.match(body.formId, /^[a-z\d]+$/);
  assert.equal('trap' in body, false);
});

test('success is only claimed after the script says so', async () => {
  const form = make('sheet', SHEET);
  assert.equal((await send(form, answers, {}, reply(200, '<html>Sign in</html>'))).status, 'failed');
  assert.equal((await send(form, answers, {}, reply(200, { ok: false, error: 'x' }))).status, 'failed');
  const lost = await send(form, answers, {}, async () => { throw new TypeError('Failed to fetch'); });
  assert.equal(lost.status, 'failed');
  assert.equal(lost.unsure, true);
  assert.match(lost.note, /can’t be sure/);
});

test('Discord: waits for confirmation, pings nobody, explains failures', async () => {
  const hook = `https://discord.com/api/webhooks/123456/${'a'.repeat(68)}`;
  const form = make('discord', hook);
  let seen;
  await send(form, { q1: '@everyone', q3: null }, {}, async (url, init) => { seen = { url, body: JSON.parse(init.body) }; return new Response('{}'); });
  assert.equal(seen.url, `${hook}?wait=true`);
  assert.deepEqual(seen.body.allowed_mentions, { parse: [] });
  assert.equal((await send(form, answers, {}, reply(404, {}))).gone, true);
  assert.match((await send(form, answers, {}, reply(429, {}))).note, /minute/);
  assert.equal((await send(form, answers, { trap: 'x' }, () => assert.fail('spam is not forwarded'))).status, 'sent');
});

test('Discord messages stay inside the documented limits', () => {
  const qs = Array.from({ length: 40 }, (_, i) => ({ type: 'long', text: 'Q', key: `Question ${i}` }));
  const form = make('none', '', qs);
  const all = Object.fromEntries(form.qs.map((q) => [q.id, 'x'.repeat(4000)]));
  const [embed] = discordBody(form, all).embeds;
  assert.equal(embed.fields.length, 25);
  assert.ok(embed.fields.every((f) => f.name.length <= 256 && f.value.length <= 1024 && f.value));
  assert.ok(embed.title.length + embed.fields.reduce((n, f) => n + f.name.length + f.value.length, 0) <= 6000);
});

test('mailto follows RFC 6068', async () => {
  const form = make('email', 'me+forms@example.com');
  const href = mailtoHref(form, answers);
  assert.match(href, /^mailto:me%2Bforms@example\.com\?subject=RSVP&body=/);
  assert.match(href, /Priya%20%26%20Co%0D%0A/);
  assert.match(href, /Line%20one%0D%0ALine%20two$/);
  let opened;
  assert.equal((await send(form, answers, { open: (h) => { opened = h; } })).status, 'handoff');
  assert.equal(opened, href);
});

test('copied answers read like a note', () => {
  assert.equal(answersText(make('none', ''), { q1: 'Priya', q3: null }), 'RSVP\n\nName: Priya\nNote: Skipped');
  assert.equal(payload(make('none', ''), { q1: 'x' }, { trap: 'y' }).trap, 'y');
});

test('why an email was refused reaches the builder', async () => {
  const form = { ...make('email', 'me@example.com'), to: { type: 'email', value: 'me@example.com', sig: 'x'.repeat(43) } };
  const { status, code, final } = await send(form, answers, { id: 'one', source: { id: 'abc1234' } }, reply(410, { error: 'stopped', say: 'x' }));
  assert.deepEqual([status, code, final], ['failed', 'stopped', true]);
});

const ZAP = 'https://hooks.zapier.com/hooks/catch/1234567/f8f22dgg/';

test('the webhook body is what the guide documents', () => {
  const form = make('webhook', ZAP, [{ type: 'text', text: 'Name?', key: 'Name' }, { type: 'say', text: 'Hi' }, { type: 'multi', text: 'Food?', key: 'Food', options: ['Vegan', 'No nuts'] }, { type: 'long', text: 'Note?', key: 'Note', required: false }]);
  const now = new Date('2026-12-23T18:04:11Z');
  assert.deepEqual(hookBody(form, { q1: 'Ada', q3: ['Vegan'], q4: null }, { id: 'one', link: 'abc1234', now }), {
    id: 'one', form: { title: 'RSVP', id: 'abc1234' }, submitted_at: '2026-12-23T18:04:11.000Z',
    answers: { Name: 'Ada', Food: ['Vegan'], Note: '' },
    questions: [{ key: 'Name', text: 'Name?', type: 'text' }, { key: 'Food', text: 'Food?', type: 'multi' }, { key: 'Note', text: 'Note?', type: 'long' }],
  });
  assert.deepEqual(hookBody(form, {}, { id: 'one', now }).form, { title: 'RSVP' }, 'no id for a long link');
});

test('Zapier is posted to directly, without a preflight', async () => {
  let seen;
  const source = { id: 'abc1234' };
  assert.equal((await send(make('webhook', ZAP), answers, { id: 'one', source }, async (url, init) => { seen = { url, ...init }; return new Response('{}'); })).status, 'sent');
  assert.equal(seen.url, ZAP);
  assert.deepEqual(Object.keys(seen.headers), ['Content-Type']);
  assert.match(seen.headers['Content-Type'], /^text\/plain/);
  assert.deepEqual(Object.keys(JSON.parse(seen.body)), ['id', 'form', 'submitted_at', 'answers', 'questions']);
  assert.equal((await send(make('webhook', ZAP), answers, {}, reply(410, ''))).final, true);
  assert.match((await send(make('webhook', ZAP), answers, {}, async () => { throw new TypeError('x'); })).note, /could arrive twice/);
});

test('other webhooks go through the Worker, with no address in the request for a short link', async () => {
  for (const to of ['https://hook.eu1.make.com/abc', 'https://acme.app.n8n.cloud/webhook/x', 'https://n8n.acme-tools.com/webhook/x']) {
    let seen;
    await send(make('webhook', to), answers, { id: 'one', source: { id: 'abc1234' } }, async (url, init) => { seen = { url, body: init.body }; return new Response('{"ok":true}'); });
    assert.equal(seen.url, '/api/hook');
    assert.ok(!seen.body.includes(to));
  }
});

test('a Sheet through the webhook gets both formats, so scripts already deployed keep working', async () => {
  const bodies = [];
  const catcher = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response('{"ok":true}'); };
  await send(make('sheet', SHEET), answers, { id: 'one' }, catcher);
  await send(make('webhook', SHEET), answers, { id: 'one' }, catcher);
  const [old, now] = bodies;
  assert.deepEqual(Object.keys(old), ['formId', 'id', 'submittedAt', 'columns', 'answers'], 'links already shared send exactly what they did');
  for (const name of ['id', 'columns', 'answers']) assert.deepEqual(now[name], old[name]);
  assert.ok(now.formId && now.submittedAt && now.submitted_at && now.questions && now.form);
});

test('only public https addresses can be webhooks', async () => {
  const { checkDestination, hookRoute } = await import('../src/js/schema.js');
  for (const bad of ['http://acme-tools.com/x', 'https://localhost/x', 'https://10.0.0.1/', 'https://[::1]/', 'https://nas.local/', 'https://localhost./x', 'https://db.internal./x', 'https://botform.app./api/hook', 'https://botform.app/api/hook', 'https://me:pw@acme-tools.com/', 'acme', 'https://discord.com/api/webhooks/123456/' + 'a'.repeat(68)]) assert.equal(checkDestination('webhook', bad).ok, false, bad);
  assert.deepEqual([SHEET, ZAP, 'https://hooks.zapier.com.evil.com/'].map(hookRoute), ['sheet', 'direct', 'relay']);
});

test('the policy lets pages reach exactly the places that are posted to directly', async () => {
  const { readFileSync } = await import('node:fs');
  const headers = readFileSync(new URL('../src/static/_headers', import.meta.url), 'utf8');
  const policies = [...headers.matchAll(/^(\/\S*)\n(?:  !.*\n)?  Content-Security-Policy: .*?connect-src ([^;]+);/gm)].map(([, path, to]) => [path, to]);
  assert.deepEqual(policies.map(([path]) => path), ['/*', '/f/*', '/build/*']);
  assert.equal(policies[0][1], "'self' https://pilotfox.app");
  assert.ok(policies[1][1].includes('https://discord.com') && !policies[2][1].includes('discord'), 'only forms made long ago send there');
  for (const [, to] of policies.slice(1)) for (const host of ['script.google.com', 'script.googleusercontent.com', 'hooks.zapier.com', 'checkemail.dev']) assert.ok(to.split(' ').includes(`https://${host}`), host);
});
