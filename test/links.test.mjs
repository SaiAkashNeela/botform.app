import assert from 'node:assert/strict';
import { test } from 'node:test';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const { confirm, isMine, rememberHook } = await import('../src/js/links.js');

test('a form from someone else’s link doesn’t keep their destination', async () => {
  const hook = 'https://hook.eu1.make.com/abc';
  assert.equal(isMine({ type: 'webhook', value: hook }), false);
  rememberHook(hook);
  assert.equal(isMine({ type: 'webhook', value: hook }), true);
  assert.equal(isMine({ type: 'webhook', value: 'constructor' }), false);

  globalThis.fetch = async () => Response.json({ sig: 'mine' });
  assert.equal(isMine({ type: 'email', value: 'me@example.com', sig: 'mine' }), false);
  await confirm('Me@example.com', '123456');
  assert.equal(isMine({ type: 'email', value: 'me@example.com', sig: 'mine' }), true);
  assert.equal(isMine({ type: 'email', value: 'me@example.com', sig: 'theirs' }), false);
  assert.equal(isMine({ type: 'email', value: 'other@example.com', sig: 'valid for them' }), false);
  assert.equal(isMine({ type: 'email', value: 'me@example.com' }), false);
  assert.equal(isMine({ type: 'none', value: '' }), true);
});

test('only the last 30 webhooks are remembered', () => {
  for (let i = 0; i < 40; i += 1) rememberHook(`https://a.example.com/${i}`);
  assert.equal(Object.keys(JSON.parse(store.get('botform.webhooks'))).length, 30);
  assert.equal(isMine({ type: 'webhook', value: 'https://a.example.com/39' }), true);
});

test('two tabs don’t lose each other’s delete keys', async () => {
  const [a, b] = await Promise.all(['a', 'b'].map((tab) => import(`../src/js/links.js?${tab}`)));
  const form = (title) => ({ v: 1, title, to: { type: 'none', value: '' }, qs: [{ id: 'q1', type: 'text', text: 'Name?', key: 'Name' }] });
  let made = 0;
  globalThis.fetch = async (url, { method }) => Response.json(method === 'DELETE' ? { ok: true } : { id: `link${made += 1}`, deleteKey: 'k' });
  await a.shorten(form('A'), 'state');
  await b.shorten(form('B'), 'state');
  await a.unshorten(a.allLinks().find((l) => l.title === 'A').label);
  assert.deepEqual(Object.values(JSON.parse(store.get('botform.links'))).map((l) => l.title), ['B']);
});
