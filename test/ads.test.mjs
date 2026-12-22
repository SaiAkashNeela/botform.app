import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, lint, NO_SELLERS, parse, toDomain } from '../src/js/lib/ads.js';

const at = (text, line, kind) => lint(text, kind).filter((i) => i.line === line).map((i) => i.level);

test('spec examples pass', () => {
  const text = '# Ads.txt file for example.com:\ngreenadexchange.com, XF7342, DIRECT, 5jyxf8k54\nredssp.com, 57013, reseller # inline comment\nblueadexchange.com, XF436, DIRECT;ext=1\nMANAGERDOMAIN=yellowmediamanager.com, FR\nMANAGERDOMAIN=greenmanager.com\ncontact=adops@example.com\nsubdomain=divisionone.example.com\nOWNERDOMAIN=example.com\n';
  assert.deepEqual(lint(text), []);
  const doc = parse(text);
  assert.deepEqual([doc.direct, doc.reseller, doc.vars, doc.systems.size], [2, 1, 5, 3]);
  assert.deepEqual(lint(NO_SELLERS), []);
});

test('record problems', () => {
  assert.deepEqual(at('google.com, pub-1', 1), ['error']);
  assert.deepEqual(at('google.com, pub-1, DIRECT, x, y', 1), ['error']);
  assert.deepEqual(at('https://google.com, pub-1, DIRECT', 1), ['error']);
  assert.deepEqual(at('google, pub-1, DIRECT', 1), ['error']);
  assert.deepEqual(at('google.com, , DIRECT', 1), ['error']);
  assert.deepEqual(at('google.com, pub 1, DIRECT', 1), ['error']);
  assert.deepEqual(at('google.com, pub-1, OWNER', 1), ['error']);
  assert.deepEqual(at('google.com, pub-1, DIRECT\nGoogle.com, pub-1, direct', 2), ['warn']);
  assert.deepEqual(lint('# nothing').map((i) => i.level), ['error']);
});

test('variable problems', () => {
  assert.deepEqual(at('OWNERDOMAIN=https://example.com', 1), ['error']);
  assert.deepEqual(at('OWNERDOMAIN=www.example.com', 1), ['error']);
  assert.deepEqual(at('OWNERDOMAIN=a.com\nOWNERDOMAIN=b.com', 2), ['warn']);
  assert.deepEqual(at('MANAGERDOMAIN=a.com, FR\nMANAGERDOMAIN=b.com, fr', 2), ['error']);
  assert.deepEqual(at('MANAGERDOMAIN=a.com, FRA', 1), ['error']);
  assert.deepEqual(at('SUBDOMAIN=a.example.com', 1, 'app-ads.txt'), ['warn']);
  assert.deepEqual(at('FOO=bar', 1), ['info']);
});

test('builds', () => {
  const state = {
    kind: 'ads.txt', none: false,
    rows: [{ domain: 'https://Google.com/x', account: 'pub-0000000000000000', rel: 'DIRECT', cert: 'f08c47fec0942fa0' }, { domain: '', account: '', rel: 'DIRECT', cert: '' }, { domain: 'redssp.com', account: '57013', rel: 'RESELLER', cert: '' }],
    vars: [{ name: 'OWNERDOMAIN', value: 'example.com' }, { name: 'MANAGERDOMAIN', value: 'manager.com, fr' }, { name: 'SUBDOMAIN', value: 'a.example.com' }],
  };
  const text = build(state);
  assert.equal(text, 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\nredssp.com, 57013, RESELLER\n\nOWNERDOMAIN=example.com\nMANAGERDOMAIN=manager.com, FR\nSUBDOMAIN=a.example.com\n');
  assert.deepEqual(lint(text), []);
  assert.doesNotMatch(build({ ...state, kind: 'app-ads.txt' }), /SUBDOMAIN/);
  assert.equal(build({ kind: 'ads.txt', none: true, rows: [], vars: [] }), `${NO_SELLERS}\n`);
  assert.equal(toDomain('HTTP://a.B.com:80/x'), 'a.b.com');
});
