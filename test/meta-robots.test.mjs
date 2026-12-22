import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, extensions, folder, rules, warnings } from '../src/js/lib/meta-robots.js';

const base = { bot: 'robots', on: [], none: false, snippet: '', image: '', video: '', until: '', training: '', grounding: '', scope: 'all', ext: 'pdf', folder: '' };
const s = (o) => ({ ...base, ...o });

test('rules', () => {
  assert.deepEqual(rules(s({ on: ['nofollow', 'noindex'], none: true })), ['none']);
  assert.deepEqual(rules(s({ on: ['noindex'], snippet: '-1', image: 'large', video: '0', until: '2027-01-31' })), ['noindex', 'max-snippet:-1', 'max-image-preview:large', 'max-video-preview:0', 'unavailable_after: 2027-01-31']);
  assert.deepEqual(rules(s({ snippet: 'x' })), []);
});

test('formats', () => {
  const x = s({ on: ['noindex', 'nofollow'], scope: 'ext', ext: 'pdf, .docx' });
  assert.equal(build(x, 'meta'), '<meta name="robots" content="noindex, nofollow">\n');
  assert.equal(build(s({ on: ['noindex'], bot: 'googlebot' }), 'header'), 'X-Robots-Tag: googlebot: noindex\n');
  assert.equal(build(x, 'cloudflare'), '/*.pdf\n  X-Robots-Tag: noindex, nofollow\n/*.docx\n  X-Robots-Tag: noindex, nofollow\n');
  assert.equal(build(x, 'nginx'), 'location ~* \\.(pdf|docx)$ {\n  add_header X-Robots-Tag "noindex, nofollow";\n}\n');
  assert.equal(build(x, 'apache'), '<FilesMatch "\\.(pdf|docx)$">\n  Header set X-Robots-Tag "noindex, nofollow"\n</FilesMatch>\n');
  assert.equal(build(s({ on: ['noindex'], scope: 'folder', folder: 'drafts' }), 'netlify'), '/drafts/*\n  X-Robots-Tag: noindex\n');
  assert.equal(build(s({}), 'meta'), '');
});

test("Microsoft's AI preferences always target bingbot, and the second Apache header is added, not set", () => {
  const x = s({ on: ['nosnippet'], training: 'disallow', grounding: 'disallowextended' });
  assert.equal(build(x, 'meta'), '<meta name="robots" content="nosnippet">\n<meta name="bingbot" content="ai-training:disallow, ai-grounding:disallowextended">\n');
  assert.equal(build(x, 'apache'), 'Header set X-Robots-Tag "nosnippet"\nHeader add X-Robots-Tag "bingbot: ai-training:disallow, ai-grounding:disallowextended"\n');
});

test('warnings', () => {
  const has = (o, re) => warnings(s(o), 'meta').some((i) => re.test(i.msg));
  assert.ok(has({ on: ['indexifembedded'] }, /without noindex/));
  assert.ok(has({ on: ['noarchive'], bot: 'googlebot' }, /Google ignores noarchive/));
  assert.ok(has({ on: ['notranslate'], bot: 'bingbot' }, /does not list notranslate/));
  assert.ok(has({ on: ['noarchive', 'nocache'] }, /looser/));
  assert.ok(has({ video: '1.5' }, /whole number/));
  assert.deepEqual(warnings(s({ image: 'large' }), 'meta'), []);
});

test('paths', () => {
  assert.deepEqual(extensions('*.pdf, docx  .x;y'), ['pdf', 'docx']);
  assert.equal(folder(''), '/');
  assert.equal(folder('/a/b'), '/a/b/');
});
