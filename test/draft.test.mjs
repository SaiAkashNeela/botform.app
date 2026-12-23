import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankQuestion, changeOptions, changeText, changeType, duplicate, freshId, move, remove, renameKey, sample, sampleAnswers, samplesBefore, starter } from '../src/js/draft.js';
import { check, pipe, walk } from '../src/js/engine.js';
import { blankForm, normalize, problems, TYPES } from '../src/js/schema.js';

const form = (...qs) => ({ ...blankForm(), qs });
const get = (f, id) => f.qs.find((q) => q.id === id);

test('the starting form can be shared as it is', () => {
  assert.deepEqual(problems(normalize(starter())).filter((p) => p.level === 'stop'), []);
  assert.deepEqual(normalize(starter()).qs.map((q) => q.key), ['Name', 'Help']);
});

test('every type makes a blank question that survives normalising', () => {
  for (const type of Object.keys(TYPES)) {
    const f = form(blankQuestion(blankForm(), type));
    assert.equal(normalize(f).qs[0].type, type);
  }
});

test('ids are never reused while they are taken', () => {
  assert.equal(freshId(form({ id: 'q2', type: 'say', text: '' })), 'q3');
  assert.equal(freshId(blankForm()), 'q1');
});

test('the column name follows the text until it is typed by hand', () => {
  let f = form(blankQuestion(blankForm(), 'text'));
  f = changeText(f, 'q1', 'What is your favourite cheese?');
  assert.equal(get(f, 'q1').key, 'Favourite cheese');
  f = { ...f, qs: [{ ...f.qs[0], auto: false }] };
  f = changeText(f, 'q1', 'And your favourite wine?');
  assert.equal(get(f, 'q1').key, 'Favourite cheese');
});

test('two questions never share a column', () => {
  let f = form({ id: 'q1', type: 'email', text: 'Email?', key: 'Email' });
  const q = blankQuestion(f, 'email');
  assert.equal(q.key, 'Email 2');
  f = duplicate(f, 'q1').form;
  assert.deepEqual(f.qs.map((x) => x.key), ['Email', 'Email 2']);
});

test('renaming a column carries every {slot} with it', () => {
  const f = {
    ...form(
      { id: 'q1', type: 'text', text: 'Name?', key: 'Name' },
      { id: 'q2', type: 'text', text: 'Hi {name}, {Name:full}, {Name|friend} and {Names}', key: 'B' },
    ),
    bye: 'Bye { Name }',
  };
  const next = renameKey(f, 'q1', 'First $& name');
  assert.equal(get(next, 'q2').text, 'Hi {First $& name}, {First $& name:full}, {First $& name|friend} and {Names}');
  assert.equal(next.bye, 'Bye {First $& name}');
  assert.equal(get(f, 'q1').key, 'Name');
});

test('an automatic rename keeps later messages working', () => {
  let f = form({ id: 'q1', type: 'text', text: 'Your name?', key: 'Name', auto: true }, { id: 'q2', type: 'say', text: 'Hello {Name}' });
  f = changeText(f, 'q1', 'What is your favourite cheese?');
  assert.equal(pipe(normalize(f), { q1: 'Brie' }, get(f, 'q2').text), 'Hello Brie');
});

test('moving a question drops only the jumps that would point backwards', () => {
  const f = form(
    { id: 'q1', type: 'yesno', text: 'A?', key: 'A', rules: [{ op: 'is', value: 'No', to: 'q3' }, { op: 'is', value: 'Yes', to: 'end' }] },
    { id: 'q2', type: 'text', text: 'B?', key: 'B' },
    { id: 'q3', type: 'text', text: 'C?', key: 'C' },
  );
  const down = move(f, 0, 2);
  assert.deepEqual(down.form.qs.map((q) => q.id), ['q2', 'q3', 'q1']);
  assert.equal(down.lost, 1);
  assert.deepEqual(get(down.form, 'q1').rules.map((r) => r.to), ['end']);
  assert.equal(move(f, 1, 2).lost, 0);
  assert.equal(f.qs[0].rules.length, 2);
});

test('removing a question removes the jumps to it', () => {
  const f = form(
    { id: 'q1', type: 'yesno', text: 'A?', key: 'A', rules: [{ op: 'is', value: 'No', to: 'q2' }] },
    { id: 'q2', type: 'text', text: 'B?', key: 'B' },
  );
  assert.deepEqual(remove(f, 'q2').qs.map((q) => q.rules), [[]]);
});

test('changing type keeps the text, a chosen column name and matching choices', () => {
  let f = form({ id: 'q1', type: 'choice', text: 'Size?', key: 'Shirt', required: false, options: ['S', 'M'], other: true });
  f = changeType(f, 'q1', 'multi');
  assert.deepEqual(get(f, 'q1').options, ['S', 'M']);
  assert.equal(get(f, 'q1').key, 'Shirt');
  assert.equal(get(f, 'q1').required, false);
  f = changeType(f, 'q1', 'rating');
  assert.equal(get(f, 'q1').options, undefined);
  assert.equal(get(f, 'q1').max, 5);
  f = changeType(changeType(f, 'q1', 'say'), 'q1', 'text');
  assert.equal(get(f, 'q1').text, 'Size?');
  assert.equal(get(f, 'q1').key, 'Size');
});

test('sample answers pass the same checks as real ones and reach the end', () => {
  const qs = Object.keys(TYPES).map((type, i) => ({ id: `q${i + 1}`, type, text: `${type}?`, options: ['One', 'Two', 'Three'], min: 4, max: type === 'number' ? 9 : 5 }));
  const f = normalize(form(...qs));
  for (const q of f.qs.filter((x) => x.type !== 'say' && x.type !== 'phone')) assert.equal(check(q, sample(q)).ok, true, q.type);
  const answers = sampleAnswers(f);
  assert.equal(walk(f, answers).at, 'end');
  assert.equal(Object.keys(answers).length, f.qs.length - 1);
  assert.deepEqual(Object.keys(samplesBefore(f, 'q3')), ['q1', 'q2']);
});

test('rewording a choice keeps the jumps that depend on it', () => {
  const f = form({ id: 'q1', type: 'choice', text: 'Size?', key: 'Size', options: ['Small', 'Large'], rules: [{ op: 'is', value: 'Large', to: 'end' }] });
  assert.equal(changeOptions(f, 'q1', ['Small', 'Huge']).qs[0].rules[0].value, 'Huge');
  assert.equal(changeOptions(f, 'q1', ['Small', 'Medium', 'Large']).qs[0].rules[0].value, 'Large');
  assert.equal(changeOptions(f, 'q1', ['Small']).qs[0].rules[0].value, 'Large');
});
