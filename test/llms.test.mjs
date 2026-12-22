import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, checkForm, lint, parse } from '../src/js/lib/llms.js';

const at = (text, line) => lint(text).filter((i) => i.line === line).map((i) => i.level);
const state = {
  name: 'FastHTML', summary: 'FastHTML is a python library.\nIt uses HTMX.', base: 'https://www.fastht.ml/docs/', details: 'Important notes:\n\n- Not compatible with FastAPI syntax',
  sections: [
    { name: 'Docs', summary: '', links: [{ name: 'Quick start', url: 'tutorials/quickstart.html.md', notes: 'A brief overview' }, { name: '', url: '', notes: '' }] },
    { name: 'Examples', summary: 'Complete apps.', links: [{ name: 'To [do]', url: 'https://example.com/a (b).md', notes: '' }] },
  ],
};

test('builds the documented order', () => {
  assert.equal(build(state), `# FastHTML

> FastHTML is a python library. It uses HTMX.

Base URL: https://www.fastht.ml/docs/

Important notes:

- Not compatible with FastAPI syntax

## Docs

- [Quick start](tutorials/quickstart.html.md): A brief overview

## Examples

Complete apps.

- [To (do)](https://example.com/a%20%28b%29.md)
`);
  assert.deepEqual(lint(build(state)), []);
  const doc = parse(build(state));
  assert.equal(doc.name, 'FastHTML');
  assert.equal(doc.links, 2);
  assert.deepEqual(doc.sections.map((s) => s.name), ['Docs', 'Examples']);
});

test('only the H1 is required', () => {
  assert.deepEqual(lint('# Name\n').map((i) => i.level), ['warn']);
  assert.deepEqual(lint('> summary\n').map((i) => i.level), ['error']);
  assert.equal(build({ name: '', summary: '', base: '', details: '', sections: [] }), '');
});

test('structure problems carry line numbers', () => {
  assert.deepEqual(at('# A\n> s\n# B', 3), ['error']);
  assert.deepEqual(at('text\n# A\n> s', 2), ['error']);
  assert.deepEqual(at('# A\n> s\n## D\n* [x](y)', 4), ['warn']);
  assert.deepEqual(at('# A\n> s\n## D\n- just text\n- [x](y)', 4), ['error']);
  assert.deepEqual(at('# A\n> s\n## D\n- [x](y) - notes', 4), ['warn']);
  assert.deepEqual(at('# A\n> s\n## D\n- [x](y z)', 4), ['error']);
  assert.deepEqual(at('# A\n> s\n## D\n- [x](y)\n## D\n- [x](y)', 5), ['warn']);
  assert.deepEqual(at('# A\n> s\n## Optional\n- [x](y)', 3), ['info']);
  assert.deepEqual(at('# A\n> s\nBase URL: docs/', 3), ['error']);
  assert.deepEqual(at('# A\n> s\n```\n# not a heading\n```', 4), []);
  assert.deepEqual(checkForm({ ...state, details: '## no' }).map((i) => i.level), ['error']);
});
