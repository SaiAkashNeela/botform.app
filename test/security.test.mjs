import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, contactUri, lint, parse, parseDateTime } from '../src/js/lib/security.js';

const NOW = Date.parse('2026-12-22T00:00:00Z');
const at = (text, line) => lint(text, NOW).filter((i) => i.line === line).map((i) => i.level);
const blank = { contact: [''], expires: '', encryption: [''], acknowledgments: [''], languages: '', canonical: [''], policy: [''], hiring: [''], csaf: [''], bounty: '' };
const OK = 'Contact: mailto:security@example.com\nExpires: 2027-06-30T23:59:59Z\n';

test('builds and validates its own output', () => {
  const text = build({ ...blank, contact: ['security@example.com', '+1 (201) 555-0123', 'https://example.com/report'], expires: '2027-06-30', languages: 'en,pt-BR', canonical: ['https://example.com/.well-known/security.txt'], bounty: 'True' });
  assert.equal(text, 'Contact: mailto:security@example.com\nContact: tel:+1201555-0123\nContact: https://example.com/report\nExpires: 2027-06-30T23:59:59Z\nPreferred-Languages: en, pt-BR\nCanonical: https://example.com/.well-known/security.txt\nBug-Bounty: True\n');
  assert.deepEqual(lint(text, NOW), []);
  assert.equal(build(blank), '');
});

test('RFC 9116 2.4: unsigned example', () => {
  const text = '# Our security address\nContact: mailto:security@example.com\n\n# Our OpenPGP key\nEncryption: https://example.com/pgp-key.txt\n\n# Our security policy\nPolicy: https://example.com/security-policy.html\n\n# Our security acknowledgments page\nAcknowledgments: https://example.com/hall-of-fame.html\n\nExpires: 2027-06-30T18:37:07z\n';
  assert.deepEqual(lint(text, NOW), []);
});

test('signed files: armor is skipped', () => {
  const text = `-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\n${OK}Canonical: https://example.com/.well-known/security.txt\n-----BEGIN PGP SIGNATURE-----\nVersion: GnuPG v2.2\n\n[signature]\n-----END PGP SIGNATURE-----\n`;
  assert.deepEqual(lint(text, NOW), []);
  assert.equal(parse(text, NOW).signed, true);
});

test('required and single-use fields', () => {
  assert.deepEqual(lint('Policy: https://example.com/\n', NOW).map((i) => i.msg), ['Contact is required.', 'Expires is required.']);
  assert.deepEqual(at(`${OK}Expires: 2027-01-01T00:00:00Z\n`, 3), ['error']);
  assert.deepEqual(at(`${OK}Preferred-Languages: en\nPreferred-Languages: de\n`, 4), ['error']);
  assert.deepEqual(at(`${OK}Contact: https://example.com/\n`, 3), []);
});

test('values', () => {
  assert.deepEqual(at(`${OK}Contact: security@example.com\n`, 3), ['error']);
  assert.deepEqual(at(`${OK}Policy: http://example.com/\n`, 3), ['error']);
  assert.deepEqual(at(`${OK}Policy:https://example.com/\n`, 3), ['error']);
  assert.deepEqual(at(`${OK}Encryption: openpgp4fpr:5f2de5521c63a801ab59ccb603d49de44b29100f\n`, 3), []);
  assert.deepEqual(at(`${OK}Preferred-Languages: en, x_y\n`, 3), ['error']);
  assert.deepEqual(at(`${OK}Bug-Bounty: maybe\n`, 3), ['error']);
  assert.deepEqual(at(`${OK}Foo: bar\n`, 3), ['info']);
  assert.deepEqual(at(`${OK}what is this\n`, 3), ['error']);
  assert.deepEqual(at('Expires: 2026-01-01T00:00:00Z\n', 1), ['error']);
  assert.deepEqual(at('Expires: 2029-01-01T00:00:00Z\n', 1), ['warn']);
  assert.deepEqual(at('Expires: Thu, 31 Dec 2027\n', 1), ['error']);
});

test('helpers', () => {
  assert.equal(contactUri('tel:+1-201-555-0123'), 'tel:+1-201-555-0123');
  assert.ok(Number.isNaN(parseDateTime('2027-02-30T00:00:00Z')));
  assert.equal(parseDateTime('2027-02-28t00:00:00z'), Date.UTC(2027, 1, 28));
});
