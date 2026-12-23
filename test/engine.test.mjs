import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bubbles, check, collect, display, formId, nextIndex, pipe, progress, setAnswer, summary, walk } from '../src/js/engine.js';
import { normalize } from '../src/js/schema.js';

const form = (qs, more = {}) => normalize({ v: 1, qs, ...more });

const party = form([
  { id: 'q1', type: 'text', text: 'What’s your name?', key: 'Name' },
  { id: 'q2', type: 'yesno', text: 'Can you come?', key: 'Coming', rules: [{ op: 'is', value: 'No', to: 'q5' }] },
  { id: 'q3', type: 'multi', text: 'Which days?', key: 'Days', options: ['Friday', 'Saturday', 'Sunday'], rules: [{ op: 'is', value: 'Sunday', to: 'q5' }] },
  { id: 'q4', type: 'say', text: 'Lovely, {Name}.' },
  { id: 'q5', type: 'long', text: 'Anything to add?', key: 'Note', required: false },
]);

test('walks straight through when no rule matches', () => {
  assert.deepEqual(walk(party, {}), { path: ['q1'], at: 'q1' });
  assert.deepEqual(walk(party, { q1: 'Priya' }), { path: ['q1', 'q2'], at: 'q2' });
  assert.deepEqual(walk(party, { q1: 'Priya', q2: 'Yes', q3: ['Friday'] }), { path: ['q1', 'q2', 'q3', 'q4', 'q5'], at: 'q5' });
  assert.equal(walk(party, { q1: 'Priya', q2: 'Yes', q3: ['Friday'], q5: null }).at, 'end');
});

test('jumps when a rule matches, including one item of a multiple choice', () => {
  assert.deepEqual(walk(party, { q1: 'Priya', q2: 'No' }).path, ['q1', 'q2', 'q5']);
  assert.deepEqual(walk(party, { q1: 'Priya', q2: 'Yes', q3: ['Friday', 'Sunday'] }).path, ['q1', 'q2', 'q3', 'q5']);
});

test('the first matching rule wins, and numbers compare as numbers', () => {
  const f = form([
    { id: 'q1', type: 'nps', text: 'Score?', rules: [{ op: 'gte', value: '9', to: 'q3' }, { op: 'lte', value: '6', to: 'q2' }, { op: 'any', to: 'end' }] },
    { id: 'q2', type: 'long', text: 'What went wrong?' },
    { id: 'q3', type: 'long', text: 'What went right?' },
  ]);
  assert.equal(nextIndex(f, 0, 10), 2);
  assert.equal(nextIndex(f, 0, 9), 2);
  assert.equal(nextIndex(f, 0, 0), 1);
  assert.equal(nextIndex(f, 0, 7), 3);
});

test('"is not" stays quiet for a skipped answer; "is anything" does not', () => {
  const f = (op) => form([
    { id: 'q1', type: 'choice', text: 'A or B?', options: ['A', 'B'], required: false, rules: [{ op, value: 'A', to: 'end' }] },
    { id: 'q2', type: 'text', text: 'More?' },
  ]);
  assert.equal(nextIndex(f('not'), 0, 'B'), 2);
  assert.equal(nextIndex(f('not'), 0, null), 1);
  assert.equal(nextIndex(f('any'), 0, null), 2);
});

test('a say step can jump too', () => {
  const f = form([{ id: 'q1', type: 'say', text: 'Bye', rules: [{ op: 'any', to: 'end' }] }, { id: 'q2', type: 'text', text: 'Never' }]);
  assert.deepEqual(walk(f, {}), { path: ['q1'], at: 'end' });
});

test('changing an earlier answer keeps what still applies and drops what does not', () => {
  const full = { q1: 'Priya', q2: 'Yes', q3: ['Friday'], q5: 'See you there' };
  assert.deepEqual(setAnswer(party, full, 'q1', 'Asha'), { ...full, q1: 'Asha' });
  assert.deepEqual(setAnswer(party, full, 'q2', 'No'), { q1: 'Priya', q2: 'No', q5: 'See you there' });
  const back = setAnswer(party, { q1: 'Priya', q2: 'No', q5: 'Sorry' }, 'q2', 'Yes');
  assert.equal(walk(party, back).at, 'q3', 'asks the question the new answer opened up');
});

test('progress counts questions, not statements', () => {
  assert.deepEqual(progress(party, {}), { done: 0, total: 4 });
  assert.deepEqual(progress(party, { q1: 'Priya' }), { done: 1, total: 4 });
  assert.deepEqual(progress(party, { q1: 'Priya', q2: 'No' }), { done: 2, total: 3 });
  assert.deepEqual(progress(party, { q1: 'Priya', q2: 'No', q5: null }), { done: 3, total: 3 });
});

test('piping fills slots, drops empty ones cleanly and uses a first name', () => {
  assert.equal(pipe(party, { q1: 'Priya Raman' }, 'Nice to meet you, {Name}!'), 'Nice to meet you, Priya!');
  assert.equal(pipe(party, { q1: 'Priya Raman' }, 'For {name:full}.'), 'For Priya Raman.');
  assert.equal(pipe(party, {}, 'Nice to meet you, {Name}!'), 'Nice to meet you!');
  assert.equal(pipe(party, {}, 'Hello {Name|there}!'), 'Hello there!');
  assert.equal(pipe(party, { q3: ['Friday', 'Sunday'] }, 'Days: {Days}'), 'Days: Friday, Sunday');
  assert.equal(pipe(party, {}, 'A {literal} brace'), 'A {literal} brace');
  assert.equal(pipe(party, { q1: '$& $1' }, 'Hi {Name:full}'), 'Hi $& $1', 'answers are never read as replacement patterns');
});

test('piping and answers are safe in Hindi, Telugu and Arabic', () => {
  for (const name of ['प्रिया शर्मा', 'ప్రియ', 'ليلى حداد']) {
    assert.equal(pipe(party, { q1: name }, '{Name:full}'), name);
    assert.deepEqual(check(party.qs[0], `  ${name} `), { ok: true, value: name });
  }
  const arabic = form([{ type: 'text', text: 'ما اسمك؟', key: 'الاسم' }]);
  assert.equal(pipe(arabic, { q1: 'ليلى' }, 'أهلاً {الاسم}'), 'أهلاً ليلى');
});

const q = (type, more = {}) => form([{ type, text: '?', ...more }]).qs[0];
const good = (question, raw, value = raw) => assert.deepEqual(check(question, raw), { ok: true, value }, `${question.type}: ${raw}`);
const bad = (question, raw) => {
  const result = check(question, raw);
  assert.equal(result.ok, false, `${question.type} should refuse ${JSON.stringify(raw)}`);
  assert.ok(result.say.length > 5);
};

test('email, link and phone checks', () => {
  for (const ok of ['a@b.co', 'first.last+tag@mail.example.org', 'jörg@exämple.de']) good(q('email'), ok);
  for (const no of ['nope', 'a@b', 'a b@c.com', '@c.com', 'a@.com', 'a@b.com, c@d.com']) bad(q('email'), no);
  good(q('url'), 'example.com/a?b=1', 'https://example.com/a?b=1');
  good(q('url'), 'http://example.com', 'http://example.com/');
  good(q('url'), 'example.com:8080/a', 'https://example.com:8080/a');
  for (const no of ['hello', 'javascript:alert(1)', 'data:text/html,x', 'exa mple.com', 'https://user:pw@example.com']) bad(q('url'), no);
  for (const ok of ['+44 20 7946 0958', '(415) 555-0132', '098-765-43210', '९८७६५४३२१०']) good(q('phone'), ok);
  for (const no of ['12345', 'call me', '1234567890123456789012']) bad(q('phone'), no);
});

test('numbers, with grouping, decimals and limits', () => {
  good(q('number'), '42', 42);
  good(q('number'), '-3.5', -3.5);
  good(q('number'), '3,5', 3.5);
  good(q('number'), '1,250', 1250);
  good(q('number'), '12,34,567', 1234567);
  good(q('number'), '0,125', 0.125);
  good(q('number'), '1.250,50', 1250.5);
  good(q('number'), '0', 0);
  for (const no of ['ten', '1e5', '0x10', '1.2.3', 'Infinity']) bad(q('number'), no);
  bad(q('number', { min: 1, max: 10 }), '0');
  bad(q('number', { min: 1, max: 10 }), '11');
  good(q('number', { min: 1, max: 10 }), '10', 10);
});

test('choices, ratings and dates', () => {
  const pick = q('choice', { options: ['Tea', 'Coffee'] });
  good(pick, 'Tea');
  bad(pick, 'Milk');
  good(q('choice', { options: ['Tea'], other: true }), 'Milk');
  const many = q('multi', { options: ['A', 'B'] });
  good(many, ['A', 'B', 'A'], ['A', 'B']);
  bad(many, []);
  bad(many, ['C']);
  good(q('yesno'), 'Yes');
  bad(q('yesno'), 'Maybe');
  good(q('rating'), 5);
  bad(q('rating'), 6);
  bad(q('rating'), 0);
  good(q('nps'), 0);
  bad(q('nps'), 11);
  good(q('date'), '2028-02-29');
  bad(q('date'), '2026-02-29');
  bad(q('date'), 'tomorrow');
});

test('required and optional', () => {
  bad(q('text'), '   ');
  for (const type of ['text', 'long', 'email', 'phone', 'number', 'url', 'rating', 'nps', 'date', 'yesno']) good(q(type, { required: false }), '', null);
  good(q('multi', { required: false, options: ['A'] }), [], null);
  bad(q('text'), 'x'.repeat(501));
});

test('collect keeps question order, uses column names and leaves out skipped branches', () => {
  assert.deepEqual(Object.entries(collect(party, { q5: null, q2: 'No', q1: 'Priya' })), [['Name', 'Priya'], ['Coming', 'No'], ['Note', '']]);
  assert.deepEqual(summary(party, { q1: 'Priya', q2: 'No', q5: null }).at(-1), { key: 'Note', text: 'Skipped' });
});

test('zero is an answer', () => {
  const f = form([{ type: 'nps', text: '?', key: 'Score' }]);
  assert.deepEqual(collect(f, { q1: 0 }), { Score: 0 });
  assert.equal(display(f.qs[0], 0), '0');
});

test('dates read naturally and never slip a day', () => {
  assert.equal(display({ type: 'date' }, '2026-01-01', 'en-GB'), '1 January 2026');
});

test('blank lines split bubbles; the form id follows the questions, not the destination', () => {
  assert.deepEqual(bubbles('One\nline\n\n Two \n\n\n'), ['One\nline', 'Two']);
  assert.equal(formId(party), formId({ ...party, to: { type: 'email', value: 'a@b.co' } }));
  assert.notEqual(formId(party), formId(form([{ type: 'text', text: 'Other' }])));
  const renamed = JSON.parse(JSON.stringify(party).replace(/"q(\d)"/g, '"z$1"'));
  assert.equal(formId(party), formId(renamed), 'the draft and its link agree');
});
