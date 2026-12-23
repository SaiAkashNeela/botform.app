// Runs the real generated Apps Script against a small stand-in for Google's services.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { buildScript } from '../src/js/script.js';

const template = readFileSync(new URL('../src/apps-script/Code.gs', import.meta.url), 'utf8');

function sheet(name, rows = []) {
  const self = {
    name, rows, frozen: 0,
    getLastRow: () => rows.length,
    getLastColumn: () => Math.max(0, ...rows.map((r) => r.length)),
    setName: (next) => { self.name = next; return self; },
    setFrozenRows: (n) => { self.frozen = n; },
    getRange: (row, col, height, width) => {
      const range = {
        getValues: () => Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => rows[row - 1 + y]?.[col - 1 + x] ?? '')),
        setValues: (values) => {
          assert.equal(values.length, height);
          values.forEach((line, y) => {
            assert.equal(line.length, width, 'the grid must match the range');
            rows[row - 1 + y] ??= [];
            line.forEach((value, x) => { rows[row - 1 + y][col - 1 + x] = value; });
          });
          return range;
        },
        setFontWeight: () => range,
      };
      return range;
    },
  };
  return self;
}

function run(options = {}, tabs = [sheet('Sheet1')], more = {}) {
  const log = { mail: [], locks: 0, flushed: 0 };
  const cache = new Map();
  const context = {
    console: { warn() {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name) => tabs.find((t) => t.name === name) ?? null,
        getSheets: () => tabs,
        insertSheet: (name) => { const tab = sheet(name); tabs.push(tab); return tab; },
        getUrl: () => 'https://docs.google.com/spreadsheets/d/x/edit',
      }),
      flush: () => { log.flushed += 1; },
    },
    LockService: { getScriptLock: () => ({ waitLock: () => { log.locks += 1; }, releaseLock: () => { log.locks -= 1; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v, s) => { assert.ok(s <= 21600 && k.length <= 250); cache.set(k, v); } }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType() { return this; } }),
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    MailApp: { sendEmail: (...args) => { log.mail.push(args); } },
    ...more,
  };
  vm.createContext(context);
  vm.runInContext(buildScript(template, options), context);
  const post = (data) => JSON.parse(context.doPost({ postData: { contents: typeof data === 'string' ? data : JSON.stringify(data) } }).text);
  return { post, get: () => JSON.parse(context.doGet().text), doPost: context.doPost, tabs, log };
}

const answer = (answers, more = {}) => ({ id: 'a1', columns: ['Name', 'Coming', 'Note'], answers, ...more });
const plain = (row) => JSON.parse(JSON.stringify(row.slice(1)));
const isDate = (value) => Object.prototype.toString.call(value) === '[object Date]';

test('the first answer names the tab, writes the header and adds a row', () => {
  const { post, tabs, log } = run();
  assert.deepEqual(post(answer({ Name: 'Priya', Coming: 'No' })), { ok: true, repeat: false });
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].name, 'Answers');
  assert.equal(tabs[0].frozen, 1);
  assert.deepEqual([...tabs[0].rows[0]], ['Received', 'Name', 'Coming', 'Note']);
  assert.ok(isDate(tabs[0].rows[1][0]));
  assert.deepEqual(plain(tabs[0].rows[1]), ['Priya', 'No', '']);
  assert.equal(log.locks, 0, 'the lock is always given back');
  assert.equal(log.flushed, 1);
});

test('new questions become new columns; old rows and columns stay put', () => {
  const { post, tabs } = run();
  post(answer({ Name: 'Priya' }, { columns: ['Name'] }));
  post(answer({ Phone: '555', Name: 'Asha' }, { id: 'a2', columns: ['Phone', 'Name'] }));
  assert.deepEqual([...tabs[0].rows[0]], ['Received', 'Name', 'Phone']);
  assert.deepEqual(plain(tabs[0].rows[2]), ['Asha', '\'555']);
});

test('columns the owner moved are still found by name', () => {
  const { post, tabs } = run({}, [sheet('Answers', [['Note', 'Received', 'Name']])]);
  post(answer({ Name: 'Priya', Note: 'Hi' }, { columns: ['Name', 'Note'] }));
  assert.equal(tabs[0].rows[1][0], 'Hi');
  assert.equal(tabs[0].rows[1][2], 'Priya');
  assert.ok(isDate(tabs[0].rows[1][1]), 'the date follows its column');
});

test('a Sheet already in use is left alone', () => {
  const { post, tabs } = run({}, [sheet('Budget', [['Rent', 900]])]);
  post(answer({ Name: 'Priya' }));
  assert.deepEqual(tabs.map((t) => t.name), ['Budget', 'Answers']);
  assert.deepEqual(tabs[0].rows, [['Rent', 900]]);
});

test('a retry with the same id is saved once', () => {
  const { post, tabs } = run();
  post(answer({ Name: 'Priya' }));
  assert.deepEqual(post(answer({ Name: 'Priya' })), { ok: true, repeat: true });
  assert.equal(tabs[0].rows.length, 2);
  post(answer({ Name: 'Priya' }, { id: 'a2' }));
  assert.equal(tabs[0].rows.length, 3);
});

test('nothing a respondent types can start with a formula character', () => {
  const { post, tabs } = run();
  const nasty = { a: '=IMPORTXML("https://x.example")', b: '+44 20 7946 0958', c: '-1+1', d: '@SUM(A1)', e: '007', f: '\t=1', '=key()': 'x' };
  post(answer(nasty, { columns: [] }));
  for (const value of [...tabs[0].rows[0], ...tabs[0].rows[1].slice(1)]) assert.doesNotMatch(value, /^[\s=+\-@]/);
  assert.equal(tabs[0].rows[1][5], '\'007', 'leading zeros survive');
});

test('numbers, dates, lists and long text', () => {
  const { post, tabs } = run();
  post(answer({ n: 0, d: '2026-12-31', m: ['A', 'B'], l: 'x'.repeat(9000), u: 'प्रिया · ప్రియ · ليلى' }, { columns: [] }));
  const [n, d, m, l, u] = plain(tabs[0].rows[1]);
  assert.deepEqual([n, d, m, l.length, u], [0, '2026-12-31', 'A, B', 5000, 'प्रिया · ప్రియ · ليلى']);
});

test('spam, junk and oversized posts add no rows and still get a readable reply', () => {
  const { post, tabs, doPost } = run();
  assert.deepEqual(post(answer({ Name: 'Bot' }, { trap: 'http://spam.example' })), { ok: true });
  assert.equal(post('not json').ok, false);
  assert.equal(post({ id: 'x' }).ok, false);
  assert.equal(post('x'.repeat(200001)).ok, false);
  assert.equal(JSON.parse(doPost(undefined).text).ok, false);
  assert.equal(tabs[0].rows.length, 0);
  assert.equal(post(answer({ Name: 'x' }, { columns: Array.from({ length: 300 }, (_, i) => `k${i}`) })).ok, false);
  assert.equal(tabs[0].rows.length, 0, 'nothing is written when an answer has no column to go in');
  assert.equal(post(answer({ k1: 'x', __proto__x: 'y' }, { columns: Array.from({ length: 98 }, (_, i) => `k${i}`) })).ok, true);
  assert.equal(tabs[0].rows[0].length, 100, 'columns are capped');
  assert.deepEqual(post(answer({ Another: 'x' }, { id: 'more' })), { ok: false, error: 'This Sheet has no room for more columns' });
  assert.equal(tabs[0].rows.length, 2);
});

test('the lock is released when saving fails', () => {
  const broken = { getActiveSpreadsheet: () => { throw new Error('No Sheet'); } };
  const { post, log } = run({}, [], { SpreadsheetApp: broken });
  assert.deepEqual(post(answer({ Name: 'x' })), { ok: false, error: 'No Sheet' });
  assert.equal(log.locks, 0);
});

test('email code is only there when asked for', () => {
  const off = buildScript(template, { title: 'RSVP' });
  assert.doesNotMatch(off, /MailApp|notify|Session|__/);
  assert.match(off, /@OnlyCurrentDoc/);
  const on = buildScript(template, { title: 'RSVP', notify: true });
  assert.match(on, /MailApp/);
  assert.doesNotMatch(on, /<\/?notify>|__/);

  const { post, log } = run({ title: 'RSVP', notify: true });
  post(answer({ Name: 'Priya', Days: ['Fri', 'Sat'] }));
  post(answer({ Name: 'Priya', Days: ['Fri', 'Sat'] }));
  assert.equal(log.mail.length, 1, 'no second email for a retry');
  assert.equal(log.mail[0][0], 'owner@example.com');
  assert.equal(log.mail[0][1], 'New answer: RSVP');
  assert.match(log.mail[0][2], /Days: Fri, Sat/);
});

test('a failed email never loses the answer', () => {
  const { post, tabs } = run({ notify: true }, undefined, { MailApp: { sendEmail: () => { throw new Error('quota'); } } });
  assert.equal(post(answer({ Name: 'Priya' })).ok, true);
  assert.equal(tabs[0].rows.length, 2);
});

test('form titles can’t break out of the script', () => {
  for (const title of ['*/ evil(); /*', '__TITLE__*/ evil(); /*', '__FORM__*/ evil(); /*', '"); evil(); ("', '$& $1 \\', '</script>\n@OnlyCurrentDoc', 'मेरा फ़ॉर्म']) {
    const { get, post, log } = run({ title, notify: true }, undefined, { evil: () => assert.fail('ran code from a title') });
    assert.deepEqual(get(), { ok: true, botform: 1 });
    post(answer({ Name: 'x' }));
    assert.equal(log.mail[0][1], `New answer: ${title.replace(/\s+/g, ' ')}`);
  }
});

test('the webhook format fills the same columns as the first one did', () => {
  const tabs = [sheet('Sheet1')];
  const body = {
    id: 'w1', form: { title: 'Party', id: 'abc1234' }, submitted_at: '2026-12-23T10:00:00.000Z',
    answers: { Name: '=1+1', Food: ['Vegan', 'காய்'] },
    questions: [{ key: 'Name', text: 'Name?', type: 'text' }, { key: 'Guests', text: 'How many?', type: 'number' }, { key: 'Food', text: 'Food?', type: 'multi' }],
  };
  const { post } = run({}, tabs);
  assert.deepEqual(post(body), { ok: true, repeat: false });
  const [answers] = tabs.filter((t) => t.name === 'Answers');
  assert.deepEqual([...answers.rows[0]].slice(1), ['Name', 'Guests', 'Food'], 'question order, even for a question nobody was asked');
  assert.match(String(answers.rows[1][1]), /^'=1\+1$/, 'a formula is stored as text');
  assert.match(String(answers.rows[1][3]), /Vegan.*காய்/);
  assert.equal(post(body).repeat, true);
});

test('text that Sheets would turn into something else stays text', () => {
  const { post, tabs } = run();
  post(answer({ When: 'Dec 24', Sure: 'TRUE', Price: '$5', Day: '2027-01-15', Name: 'Priya', Guests: 2, '2027-01-15': 'x' }, { columns: [] }));
  assert.deepEqual([...tabs[0].rows[0]].slice(1), ['When', 'Sure', 'Price', 'Day', 'Name', 'Guests', "'2027-01-15"]);
  assert.deepEqual([...tabs[0].rows[1]].slice(1), ["'Dec 24", "'TRUE", "'$5", '2027-01-15', 'Priya', 2, 'x']);
});
