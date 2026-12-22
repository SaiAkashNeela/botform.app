import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blockFor, check, lint, parse, productToken, PURPOSES } from '../src/js/lib/robots.js';

const crawlers = JSON.parse(readFileSync(new URL('../data/ai-crawlers.json', import.meta.url), 'utf8'));

test('every crawler entry is complete', () => {
  for (const c of crawlers) {
    const at = c.token;
    assert.equal(productToken(c.token), c.token.toLowerCase(), at);
    assert.ok(c.operator && c.purpose, at);
    assert.ok(c.category in PURPOSES, at);
    assert.ok(['yes', 'no', 'partial', 'unstated'].includes(c.honours), at);
    assert.equal(new URL(c.docs).protocol, 'https:', at);
    assert.match(c.verified, /^20\d\d-\d\d-\d\d$/, at);
    if (c.ua) assert.ok(c.ua.toLowerCase().includes(c.token.toLowerCase()), at);
  }
  assert.equal(new Set(crawlers.map((c) => c.token.toLowerCase())).size, crawlers.length);
});

test('no e-mail addresses in the data', () => {
  assert.doesNotMatch(JSON.stringify(crawlers), /[\w.]+@[\w-]+\.\w/);
});

test('a block for all of them is valid and blocks all of them', () => {
  const text = blockFor(crawlers).join('\n');
  assert.deepEqual(lint(text), []);
  for (const c of crawlers) assert.equal(check(parse(text), c.token, '/').allowed, false, c.token);
  assert.equal(check(parse(text), 'Googlebot', '/').allowed, true);
});
