import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeState, encodeState, fit } from '../src/js/lib/ui.js';

test('state survives the hash', () => {
  const state = { name: 'Zażółć 日本 🤖', list: ['a', ''], n: true };
  const code = encodeState(state);
  assert.match(code, /^[\w-]+$/);
  assert.deepEqual(decodeState(code), state);
});

test('links from strangers are forced into shape', () => {
  const shape = { name: '', on: [''], rows: [{ path: '/', type: 'disallow' }], flag: false };
  assert.deepEqual(fit({ name: 5, on: ['a', {}], rows: [{ path: '/x', evil: 1 }, null], extra: 1 }, shape), { name: '', on: ['a', ''], rows: [{ path: '/x', type: 'disallow' }, { path: '/', type: 'disallow' }], flag: false });
  assert.deepEqual(fit(null, shape), { name: '', on: [''], rows: [{ path: '/', type: 'disallow' }], flag: false });
});
