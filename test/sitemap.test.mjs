import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, escapeXml, read, validDate } from '../src/js/lib/sitemap.js';

const levels = (text) => read(text).issues.map((i) => [i.line, i.level]);

test('reads one URL per line with an optional date', () => {
  const r = read('https://example.com\n\nhttps://example.com/a 2026-01-31\nhttps://example.com/b,2026-01-31T09:30:00+01:00\nhttps://example.com/c\t2026-02-01');
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.urls, [
    { loc: 'https://example.com/', lastmod: '' }, { loc: 'https://example.com/a', lastmod: '2026-01-31' },
    { loc: 'https://example.com/b', lastmod: '2026-01-31T09:30:00+01:00' }, { loc: 'https://example.com/c', lastmod: '2026-02-01' },
  ]);
});

test('rejects what a sitemap may not contain', () => {
  assert.deepEqual(levels('https://example.com/\n/about\nhttp://example.com/x\nhttps://www.example.com/\nftp://example.com/\nhttps://example.com/#top'),
    [[2, 'error'], [3, 'error'], [4, 'error'], [5, 'error'], [6, 'warn'], [6, 'info']]);
  assert.deepEqual(levels(`https://example.com/${'a'.repeat(2027)}`), []);
  assert.deepEqual(levels(`https://example.com/${'a'.repeat(2028)}`), [[1, 'error']]);
  assert.deepEqual(levels('https://example.com/a 2026-02-30'), [[1, 'error']]);
});

test('dates: only forms the schema accepts', () => {
  for (const d of ['2026-01-31', '2026-01-31T09:30:00Z', '2026-01-31T09:30:00.45+05:30']) assert.ok(validDate(d), d);
  for (const d of ['2026', '2026-01', '2026-1-3', '2026-13-01', '2026-01-31T09:30Z', '2026-01-31T09:30:00']) assert.ok(!validDate(d), d);
});

test('escapes entities and percent-encodes', () => {
  assert.equal(escapeXml(`a&b'c"d<e>f`), 'a&amp;b&apos;c&quot;d&lt;e&gt;f');
  const [f] = build(read('https://example.com/ümlat.html?q=name&x=o\'b'));
  assert.match(f.text, /<loc>https:\/\/example\.com\/%C3%BCmlat\.html\?q=name&amp;x=o(&apos;|%27)b<\/loc>/);
});

test('optional tags come in schema order and are off by default', () => {
  const urls = read('https://example.com/');
  assert.doesNotMatch(build(urls)[0].text, /lastmod|changefreq|priority/);
  assert.match(build(urls, { lastmod: '2026-01-01', freq: 'daily', priority: '0.8' })[0].text, /<loc>.*<\/loc>\s*<lastmod>2026-01-01<\/lastmod>\s*<changefreq>daily<\/changefreq>\s*<priority>0\.8<\/priority>\s*<\/url>/);
});

test('splits at 50,000 URLs and writes an index', () => {
  const list = Array.from({ length: 100001 }, (_, i) => `https://example.com/p/${i}`).join('\n');
  const files = build(read(list));
  assert.deepEqual(files.map((f) => [f.name, f.urls]), [['sitemap.xml', 0], ['sitemap-1.xml', 50000], ['sitemap-2.xml', 50000], ['sitemap-3.xml', 1]]);
  assert.match(files[0].text, /<sitemapindex[\s\S]*<loc>https:\/\/example\.com\/sitemap-3\.xml<\/loc>/);
  assert.equal((files[1].text.match(/<url>/g) ?? []).length, 50000);
});

test('splits by bytes, counted exactly', () => {
  const urls = read('https://example.com/ä\nhttps://example.com/b\nhttps://example.com/c');
  const files = build(urls, {}, { bytes: 260 });
  assert.ok(files.length > 2);
  for (const f of files.slice(1)) assert.ok(new TextEncoder().encode(f.text).length <= 260);
});
