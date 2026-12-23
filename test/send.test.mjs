import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalize } from '../src/js/schema.js';
import { answersText, discordBody, mailtoHref, payload, send } from '../src/js/send.js';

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
