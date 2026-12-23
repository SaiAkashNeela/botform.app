import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAddress, THROWAWAY, UNREACHABLE, verdict } from '../src/js/mailcheck.js';
import { plainEmail } from '../src/js/schema.js';

// Replies from checkemail.dev, trimmed to what matters.
const reply = (score, status, disposable = false) => ({ validations: { syntax: true, domain_exists: score > 0 || disposable, mx_records: score > 0 || disposable, is_disposable: disposable }, confidence: { score, status, is_role_based: false, alias_status: 'MAYBE_NOT_ALIAS' } });
const says = (body, init) => async () => new Response(JSON.stringify(body), init);

test('throwaway addresses and ones that can’t get mail are refused, real ones aren’t', () => {
  assert.equal(verdict(reply(0, 'DISPOSABLE', true)), THROWAWAY);
  assert.equal(verdict(reply(90, 'LIKELY', true)), THROWAWAY, 'disposable wins over any score');
  assert.equal(verdict(reply(0, 'NO_MX_RECORDS')), UNREACHABLE);
  assert.equal(verdict(reply(64, 'LIKELY')), UNREACHABLE);
  for (const [score, what] of [[65, 'you+forms@gmail.com'], [80, 'hello@company.com'], [90, 'you@company.com']]) assert.equal(verdict(reply(score, 'LIKELY')), '', what);
});

test('the words people read', () => {
  assert.equal(THROWAWAY, 'Use a valid email — disposable addresses aren’t allowed.');
  assert.equal(UNREACHABLE, 'That address can’t receive email — check it.');
});

test('the address is sent encoded, and asked about once', async () => {
  const urls = [];
  const fetcher = async (url) => { urls.push(url); return new Response(JSON.stringify(reply(65, 'LIKELY'))); };
  assert.equal(await checkAddress('Me+Forms@Gmail.com', { fetcher }), '');
  assert.equal(await checkAddress('me+forms@gmail.com ', { fetcher }), '');
  assert.deepEqual(urls, ['https://checkemail.dev/validate?email=me%2Bforms%40gmail.com']);
});

test('nobody gets stuck when the service is down, busy, slow or confused', async () => {
  const down = [says({ error: 'x' }, { status: 429 }), says({}, { status: 500 }), says({}), says(null), async () => new Response('<html>'), async () => { throw new TypeError('offline'); }, () => new Promise(() => {})];
  for (const [i, fetcher] of down.entries()) assert.equal(await checkAddress(`stuck${i}@example.com`, { fetcher, patience: 30 }), '');
  assert.equal(await checkAddress('stuck0@example.com', { fetcher: says(reply(0, 'DISPOSABLE', true)) }), THROWAWAY, 'a failure isn’t remembered');
});

test('an address on an international domain is asked about by its plain name', async () => {
  const urls = [];
  assert.equal(await checkAddress('jo@Müller.de', { fetcher: async (url) => { urls.push(url); return new Response(JSON.stringify(reply(90, 'LIKELY'))); } }), '');
  assert.deepEqual(urls, ['https://checkemail.dev/validate?email=jo%40xn--mller-kva.de']);
  assert.equal(plainEmail('jo@example.com'), 'jo@example.com');
  assert.equal(plainEmail('jo@bad ü'), 'jo@bad ü');
});

test('a slip in a well-known domain gets a suggestion, without asking anyone', async () => {
  const fetcher = async () => assert.fail('asked');
  assert.equal(await checkAddress('Me@gamil.com', { fetcher }), 'Did you mean me@gmail.com?');
  assert.equal(await checkAddress('me@yahoo.con', { fetcher }), 'Did you mean me@yahoo.com?');
});
