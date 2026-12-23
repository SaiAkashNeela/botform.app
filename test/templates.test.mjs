import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decode, encode } from '../src/js/codec.js';
import { bubbles, check, isAnswered, pipe, progress, setAnswer, walk } from '../src/js/engine.js';
import { FACES } from '../src/js/faces.js';
import { COLORS, normalize, problems, TYPES } from '../src/js/schema.js';

const DIR = new URL('../src/templates/', import.meta.url);
const ORDER = ['contact-form', 'event-rsvp', 'customer-feedback', 'nps-survey', 'job-application', 'appointment-request', 'order-enquiry',
  'workshop-registration', 'bug-report', 'product-waitlist', 'wedding-rsvp', 'lead-qualifier', 'quiz', 'volunteer-sign-up'];
const GROUPS = ['Business', 'Events', 'Feedback', 'Work'];
const FIELDS = ['slug', 'order', 'name', 'group', 'blurb', 'title', 'desc', 'updated', 'h1', 'lede', 'notes', 'faq', 'form'];

const files = readdirSync(DIR).filter((name) => name.endsWith('.json'));
const templates = files
  .map((file) => ({ file, ...JSON.parse(readFileSync(new URL(file, DIR), 'utf8')) }))
  .sort((a, b) => a.order - b.order);

const asks = (form) => form.qs.filter((q) => q.type !== 'say');
const slots = (text) => [...text.matchAll(/\{([^{}|:]+)(?::full)?(?:\|[^{}]*)?\}/g)].map((m) => m[1].trim().toLowerCase());
const within = (text, max, what) => assert.ok(text.trim() && text.length <= max, `${what} is ${text.length} characters, limit ${max}: ${text}`);

// Enough answers to a question to take every way out of it, plus a skip where that is allowed.
function samples(q) {
  const span = (low, high) => Array.from({ length: high - low + 1 }, (_, i) => low + i);
  const edges = (q.rules ?? []).filter((r) => r.op !== 'any').flatMap((r) => [Number(r.value) - 1, Number(r.value), Number(r.value) + 1]);
  const low = q.min ?? 1;
  const values = {
    text: () => ['Ada Lovelace'],
    long: () => ['Two lines\nof text'],
    email: () => ['ada@example.com'],
    phone: () => ['+44 20 7946 0000'],
    url: () => ['https://example.com/'],
    date: () => ['2030-05-17'],
    yesno: () => ['Yes', 'No'],
    choice: () => q.options,
    multi: () => [...q.options.map((o) => [o]), q.options],
    rating: () => span(1, q.max),
    nps: () => span(0, 10),
    number: () => [...new Set([low, low + 1, ...edges])].filter((n) => n >= low && n <= (q.max ?? Infinity)),
  }[q.type]();
  return q.required ? values : [...values, null];
}

// Every conversation the form can have. Calls visit(answers, path) at the end of each.
function everyChat(form, visit, answers = {}) {
  const { path, at } = walk(form, answers);
  if (at === 'end') return visit(answers, path);
  const q = form.qs.find((item) => item.id === at);
  for (const value of samples(q)) {
    const result = check(q, value ?? '');
    assert.ok(result.ok, `${at} refuses ${JSON.stringify(value)}`);
    everyChat(form, visit, setAnswer(form, answers, at, result.value));
  }
}

test('the gallery is complete and in order', () => {
  assert.deepEqual(templates.map((t) => t.slug), ORDER);
  assert.deepEqual(templates.map((t) => t.order), ORDER.map((_, i) => i + 1));
});

test('names, titles, descriptions, headings and bots are unique', () => {
  const pick = { name: (t) => t.name, title: (t) => t.title, desc: (t) => t.desc, h1: (t) => t.h1, blurb: (t) => t.blurb, bot: (t) => t.form.bot.name, look: (t) => `${t.form.bot.face} ${t.form.bot.color}` };
  for (const [what, get] of Object.entries(pick)) assert.equal(new Set(templates.map(get)).size, templates.length, `duplicate ${what}`);
});

test('the set shows off every type and face, and no colour more than three times', () => {
  const forms = templates.map((t) => t.form);
  assert.deepEqual(new Set(forms.flatMap((f) => f.qs.map((q) => q.type))), new Set(Object.keys(TYPES)));
  assert.deepEqual(new Set(forms.map((f) => f.bot.face)), new Set(FACES.map((f) => f.id)));
  for (const color of Object.keys(COLORS)) assert.ok(forms.filter((f) => f.bot.color === color).length <= 3, color);
  assert.ok(forms.filter((f) => f.qs.some((q) => q.rules?.some((r) => r.op !== 'any'))).length >= 9);
});

for (const t of templates) {
  const { form } = t;

  test(`${t.slug}: page copy`, () => {
    assert.equal(t.file, `${t.slug}.json`);
    assert.deepEqual(Object.keys(t).filter((k) => k !== 'file'), FIELDS);
    assert.ok(GROUPS.includes(t.group), t.group);
    assert.ok(t.title.endsWith(' | BotForm'));
    within(t.name, 24, 'name');
    within(t.blurb, 80, 'blurb');
    within(t.title, 60, 'title');
    within(t.desc, 155, 'desc');
    within(t.h1, 60, 'h1');
    within(t.lede, 220, 'lede');
    assert.equal(t.notes.length, 3);
    t.notes.forEach((note) => within(note, 140, 'note'));
    assert.ok(t.faq.length >= 2 && t.faq.length <= 3);
    for (const [question, answer] of t.faq) {
      assert.ok(question.endsWith('?'), question);
      within(answer, 280, 'answer');
    }
  });

  test(`${t.slug}: the form survives normalize untouched and has nothing to fix`, () => {
    const clean = normalize(form);
    assert.deepEqual(clean, form);
    form.qs.forEach((q, i) => assert.deepEqual(clean.qs[i].rules, q.rules, `${q.id} lost a rule`));
    assert.deepEqual(problems(clean).filter((p) => p.level === 'stop'), []);
    assert.deepEqual(form.to, { type: 'none', value: '' });
    assert.deepEqual(form.qs.map((q) => q.id), form.qs.map((_, i) => `q${i + 1}`));
    assert.ok(asks(form).length >= 4 && asks(form).length <= 8);
    assert.ok(form.title && form.hello && form.bye);
    assert.ok(FACES.some((f) => f.id === form.bot.face), form.bot.face);
  });

  test(`${t.slug}: rules only name answers people can give`, () => {
    for (const q of form.qs) {
      const last = q.rules?.findIndex((r) => r.op === 'any') ?? -1;
      if (last >= 0) assert.equal(last, q.rules.length - 1, `${q.id} has rules after "is anything"`);
      for (const r of q.rules ?? []) {
        if (q.options && r.op !== 'any') assert.ok(q.options.includes(r.value), `${q.id}: ${r.value}`);
      }
    }
  });

  test(`${t.slug}: slots point back to earlier questions`, () => {
    const seen = new Set();
    const known = (text, where) => slots(text).forEach((key) => assert.ok(seen.has(key), `${where} uses {${key}} too early`));
    known(form.hello, 'hello');
    for (const q of form.qs) {
      known(q.text, q.id);
      if (q.key) seen.add(q.key.toLowerCase());
    }
    known(form.bye, 'bye');
  });

  test(`${t.slug}: typography and tone`, () => {
    const spoken = [form.title, form.hello, form.bye, ...form.qs.flatMap((q) => [q.text, q.hint ?? '', ...(q.options ?? [])])].join('\n');
    const page = JSON.stringify([t.name, t.blurb, t.title, t.desc, t.h1, t.lede, t.notes, t.faq]).replace(/\\?"/g, '');
    for (const text of [spoken, page]) {
      assert.doesNotMatch(text, /['"]|\.\.\./, 'straight quote or three dots');
      assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, 'emoji');
      assert.doesNotMatch(text, /awesome|supercharge|seamless|unlock|effortless/i);
    }
    assert.ok((spoken.match(/!/g) ?? []).length <= 2);
  });

  test(`${t.slug}: fits comfortably in a link and comes back the same`, async () => {
    const state = await encode(form);
    assert.ok(state.length < 2000, `${state.length} characters`);
    assert.deepEqual(await decode(state), form);
  });

  test(`${t.slug}: every branch reaches the end and nothing is unreachable`, () => {
    const met = new Set();
    let chats = 0;
    everyChat(form, (answers, path) => {
      chats += 1;
      path.forEach((id) => met.add(id));
      const { done, total } = progress(form, answers);
      assert.equal(done, total);

      // What the bot says must still read well when an answer was skipped or its question jumped over.
      const lines = path.map((id) => form.qs.find((q) => q.id === id).text);
      for (const text of [form.hello, ...lines, form.bye]) {
        // ", {Name}" vanishes cleanly when empty; any other slot needs an answer or a fallback.
        for (const [slot, key] of text.matchAll(/(?<!,\s*)\{([^{}|:]+)(?::full)?\}/g)) {
          const value = answers[form.qs.find((q) => q.key?.toLowerCase() === key.trim().toLowerCase()).id];
          assert.ok(isAnswered(value), `${slot} can be empty in: ${text}`);
        }
        const said = bubbles(pipe(form, answers, text));
        assert.ok(said.length);
        for (const bubble of said) assert.doesNotMatch(bubble, /[{}]|^[\s,.]|\s[,.?]|\s{2}/, bubble);
      }
    });
    assert.ok(chats > 0);
    assert.deepEqual(form.qs.map((q) => q.id).filter((id) => !met.has(id)), []);
  });
}
