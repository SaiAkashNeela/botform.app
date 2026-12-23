// /build/: write the script on one side, watch the chat on the other. The draft stays in this browser.
import { createChat, h } from './chat.js';
import { blankQuestion, changeOptions, changeText, changeType, duplicate, move, remove, renameKey, samplesBefore, starter } from './draft.js';
import { FACES, faceSVG } from './faces.js';
import { icon } from './icons.js';
import { COLORS, isHidden, LIMITS, normalize, OPS, opsFor, TYPES, uniqueKey, webUrl } from './schema.js';

const STORE = 'botform.draft';
const $ = (selector) => document.querySelector(selector);
const desk = $('#main');
const script = $('#script');
const titleField = $('#title');
const wide = matchMedia('(min-width: 1024px)');
const finger = matchMedia('(pointer: coarse)');

let form = starter();
let extras = { notify: false, kept: {} }; // Setup choices that belong to the draft, not to the form.
let openId = '';
let tab = 'questions';
let share = null;

// ── Keeping the draft

let saving = 0;
let keep = true;

function save() {
  clearTimeout(saving);
  if (!keep) return;
  try {
    localStorage.setItem(STORE, JSON.stringify({ form, ...extras }));
    $('#saved').textContent = 'Saved in this browser';
  } catch {
    $('#saved').textContent = 'Not saved: storage is off';
  }
}

function saved() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE));
    normalize(raw.form); // Throws when it isn't a form.
    return raw;
  } catch {
    return null;
  }
}

window.addEventListener('pagehide', () => { if (saving) save(); });

// ── Changing it

let toastTimer = 0;

function hush() {
  clearTimeout(toastTimer);
  $('#toast').hidden = true;
}

function toast(text, label, action) {
  hush();
  const box = $('#toast');
  box.replaceChildren(h('span', {}, text));
  if (label) box.append(h('button', { type: 'button', class: 'plain', onclick: () => { hush(); action(); } }, label));
  box.hidden = false;
  toastTimer = setTimeout(hush, 9000);
}

/** Every change goes through here. `paint` redraws the list; typing only needs its own row touched up. */
function set(next, { paint = false } = {}) {
  form = next;
  keep = true;
  hush();
  clearTimeout(saving);
  saving = setTimeout(save, 300);
  if (paint) draw();
  touch();
  play();
  share?.refresh();
}

const patch = (id, change) => ({ ...form, qs: form.qs.map((q) => (q.id === id ? { ...q, ...change } : q)) });
const find = (id) => form.qs.find((q) => q.id === id);

/** Puts back an earlier version, for Undo. */
function back(before, id) {
  openId = id ?? openId;
  titleField.value = before.title;
  set(before, { paint: true });
}

// ── Preview

const chat = createChat($('#chat'), normalize(form));
let playing = 0;
const visible = () => wide.matches || tab === 'preview';

function play(wait = 180) {
  clearTimeout(playing);
  if (!visible()) return;
  playing = setTimeout(() => {
    const clean = normalize(form);
    chat.show(clean, openId || 'hello', samplesBefore(clean, openId));
  }, wait);
}

function playAll() {
  clearTimeout(playing);
  chat.form = normalize(form);
  chat.restart();
}

$('#play').addEventListener('click', playAll);

// ── The list

const describe = (q) => {
  const jumps = q.rules?.length ?? 0;
  return [TYPES[q.type], q.required === false && 'optional', jumps && `${jumps} ${jumps === 1 ? 'jump' : 'jumps'}`].filter(Boolean).join(', ');
};
const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

const KIND = {
  hello: { name: 'Hello', text: () => plain(form.hello) || 'No greeting: straight to the first question' },
  bye: { name: 'Goodbye', text: () => plain(form.bye) || 'Thank you, {Name}. All sent.' },
};

/** Refreshes the words on closed rows without rebuilding anything that has focus. */
function touch() {
  for (const li of script.children) {
    const id = li.dataset.id;
    if (!id) continue;
    const q = find(id);
    const line = li.querySelector('.line b');
    const about = li.querySelector('.line small');
    if (KIND[id]) {
      if (line) line.textContent = KIND[id].text();
      if (id === 'hello' && li.querySelector('.line .fc')) li.querySelector('.line .fc').innerHTML = faceSVG(form.bot.face);
    } else if (q && line) {
      line.textContent = plain(q.text) || 'No text yet';
      line.classList.toggle('empty', !plain(q.text));
      about.textContent = describe(q);
    }
  }
  script.dataset.color = form.bot.color;
}

function row(id) {
  const q = find(id);
  const on = id === openId;
  const li = h('li', { 'data-id': id, class: on ? 'open' : null });
  const grip = q && h('button', { type: 'button', class: 'grip', 'aria-label': `Move question ${form.qs.indexOf(q) + 1}. Drag, or press the up and down arrow keys`, html: icon('grip'), onkeydown: (e) => nudge(e, id) });
  const lead = q ? h('span', { class: 'kind', html: icon(q.type) }) : h('span', { class: `kind ${id === 'hello' ? 'fc' : ''}`, 'data-mood': 'neutral', html: id === 'hello' ? faceSVG(form.bot.face) : icon('say') });
  if (!on) {
    li.append(grip ?? h('span', { class: 'grip none' }), h('button', { type: 'button', class: 'line', 'aria-expanded': 'false', onclick: () => open(id) },
      lead, h('span', { class: 'words' }, h('b', { dir: 'auto' }), h('small', {}, q ? describe(q) : KIND[id].name)), h('span', { class: 'chev', html: icon('open') })));
    return li;
  }
  const kind = q
    ? h('label', { class: 'typeof' }, h('span', { class: 'sr' }, 'Question type'), h('span', { class: 'kind', html: icon(q.type) }), select(Object.entries(TYPES), q.type, (type) => {
      set(changeType(form, id, type), { paint: true });
      script.querySelector('.open .typeof select')?.focus();
    }))
    : h('span', { class: 'typeof still' }, KIND[id].name);
  li.append(h('div', { class: 'top' }, grip ?? h('span', { class: 'grip none' }), kind, h('button', { type: 'button', class: 'plain done', 'aria-expanded': 'true', onclick: () => open('') }, 'Done')),
    h('div', { class: 'edit' }, ...(q ? editor(q) : id === 'hello' ? helloEditor() : byeEditor())));
  return li;
}

function draw() {
  const add = h('li', { class: 'adder' }, h('span', { class: 'grip none' }), h('button', { type: 'button', class: 'btn add', 'aria-expanded': 'false', 'aria-controls': 'types', html: `${icon('plus')}<span>Add a question</span>`, onclick: (e) => chooser(e.currentTarget) }));
  script.replaceChildren(row('hello'), ...form.qs.map((q) => row(q.id)), add, row('bye'));
  touch();
  script.querySelectorAll('textarea').forEach(grow);
}

function open(id, { focus = !finger.matches } = {}) {
  const was = openId;
  openId = id;
  draw();
  play(0);
  const li = script.querySelector(`[data-id="${id || was}"]`);
  if (!li) return;
  if (id) {
    if (focus) li.querySelector('.edit textarea, .edit input')?.focus({ preventScroll: true });
    else li.querySelector('.done').focus({ preventScroll: true });
    li.scrollIntoView({ block: 'nearest' });
  } else {
    li.querySelector('.line')?.focus({ preventScroll: true });
  }
}

/** The question types, laid out in place of the button that asked for them. */
function chooser(button) {
  const li = button.closest('li');
  const old = li.querySelector('.types');
  button.setAttribute('aria-expanded', String(!old));
  if (old) {
    old.remove();
    return;
  }
  const grid = h('div', { class: 'types', id: 'types', role: 'group', 'aria-label': 'Question type' }, ...Object.entries(TYPES).map(([type, label]) => h('button', {
    type: 'button', html: `${icon(type)}<span>${label}</span>`, onclick: () => add(type),
  })));
  grid.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    chooser(button);
    button.focus();
  });
  li.append(grid);
  grid.querySelector('button').focus({ preventScroll: true });
  li.scrollIntoView({ block: 'nearest' });
}

function add(type) {
  if (form.qs.length >= LIMITS.questions) {
    toast(`A form can hold ${LIMITS.questions} questions.`);
    return;
  }
  const q = blankQuestion(form, type);
  const after = form.qs.findIndex((item) => item.id === openId);
  const qs = after < 0 ? [...form.qs, q] : form.qs.toSpliced(after + 1, 0, q);
  openId = q.id;
  set({ ...form, qs }, { paint: true });
  open(q.id, { focus: true });
}

// ── Moving

function reorder(from, to, focus) {
  if (from === to || to < 0 || to >= form.qs.length) return;
  const before = form;
  const { id } = form.qs[from];
  const { form: next, lost } = move(form, from, to);
  set(next, { paint: true });
  if (focus) script.querySelector(`[data-id="${id}"] ${focus}`)?.focus();
  if (lost) toast(`Moved to ${to + 1}. ${lost === 1 ? 'A jump' : `${lost} jumps`} pointed backwards and had to go.`, 'Undo', () => back(before));
  else say(`Moved to position ${to + 1} of ${form.qs.length}`);
}

const live = h('p', { class: 'sr', 'aria-live': 'assertive' });
document.body.append(live);
const say = (text) => { live.textContent = text; };

function nudge(e, id) {
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const from = form.qs.findIndex((q) => q.id === id);
  reorder(from, from + step, '.grip');
}

script.addEventListener('pointerdown', async (e) => {
  const grip = e.target.closest('button.grip');
  if (!grip || e.button !== 0) return;
  const { drag } = await dragging();
  drag(e, grip.closest('li'), [...script.querySelectorAll('li[data-id]:not([data-id="hello"], [data-id="bye"])')], reorder);
});
const dragging = () => import('./drag.js');
(window.requestIdleCallback ?? ((run) => setTimeout(run, 800)))(() => dragging().catch(() => {}));

// ── Fields

let fieldId = 0;

function grow(area) {
  area.style.height = 'auto';
  area.style.height = `${area.scrollHeight}px`;
}

function select(entries, value, onpick) {
  const el = h('select', { onchange: () => onpick(el.value) }, ...entries.map(([key, label]) => h('option', { value: key }, label)));
  el.value = value;
  return el;
}

/** A labelled control. `props.area` makes it a text box that grows. */
function field(label, value, onedit, { area, note, ...props } = {}) {
  const id = `f${fieldId += 1}`;
  const el = h(area ? 'textarea' : 'input', { id, class: 'in-field', dir: 'auto', autocomplete: 'off', ...(area ? { rows: area } : { type: 'text' }), ...(note ? { 'aria-describedby': `${id}n` } : {}), ...props });
  el.value = value ?? '';
  el.addEventListener('input', () => {
    if (area) grow(el);
    onedit(el.value, el);
  });
  return h('div', { class: 'f' }, h('label', { for: id }, label), el, note ? h('small', { id: `${id}n` }, note) : null);
}

const tick = (label, checked, onpick) => {
  const box = h('input', { type: 'checkbox', onchange: () => onpick(box.checked) });
  box.checked = Boolean(checked);
  return h('label', { class: 'tick' }, box, h('span', {}, label));
};

/** Buttons that drop an earlier answer into the message being written. */
function slots(keys, holder) {
  if (!keys.length) return null;
  const area = holder.querySelector('textarea');
  return h('div', { class: 'slots' }, h('span', {}, 'Repeat an answer'), ...keys.slice(-4).map((key) => h('button', {
    type: 'button', dir: 'auto', 'aria-label': `Insert the answer to ${key}`, onpointerdown: (e) => e.preventDefault(), onclick: () => {
      area.setRangeText(`{${key}}`, area.selectionStart, area.selectionEnd, 'end');
      area.dispatchEvent(new Event('input'));
      area.focus();
    },
  }, `{${key}}`)));
}

const keysBefore = (id) => {
  const i = form.qs.findIndex((q) => q.id === id);
  return (i < 0 ? form.qs : form.qs.slice(0, i)).filter((q) => q.key).map((q) => q.key);
};

// ── Editors

function helloEditor() {
  const bot = (change) => set({ ...form, bot: { ...form.bot, ...change } });
  const press = (e, change) => {
    e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
    bot(change);
  };
  const name = field('Bot’s name', form.bot.name, (value) => bot({ name: value }), { maxlength: LIMITS.name });
  const faces = h('div', { class: 'faces', role: 'group', 'aria-label': 'Face' }, ...FACES.map((f) => h('button', {
    type: 'button', class: 'who', 'data-mood': 'neutral', 'aria-label': f.name, 'aria-pressed': String(f.id === form.bot.face), html: faceSVG(f.id),
    onclick: (e) => {
      // A bot that still has its own name takes the new face's name too.
      const follow = FACES.some((other) => other.name === form.bot.name);
      if (follow) name.querySelector('input').value = f.name;
      const hello = follow ? form.hello.replace(new RegExp(`(I’m|I'm|I am) ${form.bot.name}\\b`), `$1 ${f.name}`) : form.hello;
      if (hello !== form.hello) message.querySelector('textarea').value = hello;
      form = { ...form, hello };
      press(e, { face: f.id, ...(follow ? { name: f.name } : {}) });
    },
  })));
  const colors = h('div', { class: 'colors', role: 'group', 'aria-label': 'Colour' }, ...Object.entries(COLORS).map(([id, label]) => h('button', {
    type: 'button', 'data-color': id, 'aria-label': label, title: label, 'aria-pressed': String(id === form.bot.color), onclick: (e) => press(e, { color: id }),
  })));
  const message = field('First message', form.hello, (value) => set({ ...form, hello: value }), { area: 2, maxlength: LIMITS.message, note: 'Leave a blank line to start a new bubble.' });
  return [message, faces, h('div', { class: 'two' }, name, h('div', { class: 'f' }, h('span', { class: 'lab' }, 'Colour'), colors))];
}

function byeEditor() {
  const message = field('Last message', form.bye, (value) => set({ ...form, bye: value }), { area: 2, maxlength: LIMITS.message, placeholder: 'Thank you, {Name}. All sent.' });
  const link = field('Button to another page', form.redirect, (value, el) => {
    const text = value.trim();
    const url = webUrl(/^https?:/i.test(text) || !text ? text : `https://${text}`);
    el.toggleAttribute('aria-invalid', Boolean(text) && !url);
    set({ ...form, redirect: url || text });
  }, { inputmode: 'url', maxlength: LIMITS.url, placeholder: 'yoursite.com/thanks', note: 'Optional. Shown after the answers are sent.' });
  return [message, slots(keysBefore('bye'), message), link];
}

function editor(q) {
  const { id, type } = q;
  const at = form.qs.indexOf(q);
  const say = type === 'say';
  const out = [];
  const text = field(say ? 'Message' : 'Question', q.text, (value) => {
    set(changeText(form, id, value));
    const column = script.querySelector('.open [data-column]');
    if (column) column.value = find(id).key;
  }, { area: 1, maxlength: LIMITS.text, placeholder: say ? 'Something the bot says on the way' : 'What would you like to ask?' });
  out.push(text, slots(keysBefore(id), text));

  if (type === 'choice' || type === 'multi') {
    out.push(field('Choices, one per line', q.options.join('\n'), (value) => {
      set(changeOptions(form, id, value.split('\n')));
      script.querySelector('.open .jumps')?.replaceWith(jumps(find(id)));
    }, { area: 3, placeholder: 'Morning\nAfternoon\nEvening' }));
  }
  if (type === 'rating' || type === 'nps') {
    const ends = [['low', 'Label for the lowest', 'Not good'], ['high', 'Label for the highest', 'Brilliant']].map(([end, label, placeholder]) => field(label, q[end], (value) => set(patch(id, { [end]: value })), { maxlength: 40, placeholder }));
    out.push(h('div', { class: type === 'rating' ? 'three' : 'two' },
      type === 'rating' ? h('div', { class: 'f' }, h('label', { for: 'top' }, 'Out of'), Object.assign(select([3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, n]), q.max, (value) => set(patch(id, { max: Number(value) }))), { id: 'top', className: 'in-field' })) : null, ...ends));
  }
  if (type === 'number') {
    out.push(h('div', { class: 'two' }, ...[['min', 'Lowest allowed'], ['max', 'Highest allowed']].map(([end, label]) => field(label, q[end], (value) => set(patch(id, { [end]: value })), { inputmode: 'decimal', placeholder: 'No limit' }))));
  }
  if (!say) {
    const column = field('Column name', q.key, () => {}, { maxlength: LIMITS.key, 'data-column': true });
    const input = column.querySelector('input');
    // Applied when typing stops, so a half-written name never collides with another column.
    input.addEventListener('change', () => {
      const wanted = input.value.replace(/[{}|:]/g, ' ').replace(/\s+/g, ' ').trim();
      const taken = form.qs.filter((item) => item.id !== id).map((item) => item.key).filter(Boolean);
      const next = wanted ? renameKey(patch(id, { auto: false }), id, uniqueKey(wanted, taken)) : changeText(patch(id, { auto: true }), id, find(id).text);
      set(next);
      input.value = find(id).key;
    });
    const hinted = ['text', 'long', 'email', 'phone', 'number', 'url'].includes(type);
    out.push(h('div', { class: hinted ? 'two' : '' }, column, hinted ? field('Hint inside the box', q.hint, (value) => set(patch(id, { hint: value })), { maxlength: LIMITS.option, placeholder: 'Optional' }) : null));
    out.push(h('div', { class: 'ticks2' }, tick('Needs an answer', q.required !== false, (on) => set(patch(id, { required: on }))),
      type === 'choice' || type === 'multi' ? tick('Allow “Something else”', q.other, (on) => set(patch(id, { other: on }))) : null));
    out.push(jumps(q));
  }
  const step = (by) => h('button', { type: 'button', class: 'plain', disabled: at + by < 0 || at + by >= form.qs.length, onclick: () => reorder(at, at + by, '.done') }, by < 0 ? 'Move up' : 'Move down');
  out.push(h('div', { class: 'tools' }, step(-1), step(1),
    h('button', { type: 'button', class: 'plain', onclick: () => {
      const copy = duplicate(form, id);
      openId = copy.id;
      set(copy.form, { paint: true });
      open(copy.id);
    } }, 'Duplicate'),
    h('button', { type: 'button', class: 'plain danger', onclick: () => {
      const before = form;
      openId = '';
      set(remove(form, id), { paint: true });
      (script.children[at + 1]?.querySelector('.line, .add'))?.focus({ preventScroll: true });
      toast('Question deleted.', 'Undo', () => back(before, id));
    } }, 'Delete')));
  return out;
}

/** "If the answer is No, go to 5." Only forward, so a form always ends. */
function jumps(q) {
  const { id } = q;
  const at = form.qs.indexOf(q);
  const box = h('div', { class: 'jumps' });
  const targets = [...form.qs.slice(at + 1).map((next, i) => [next.id, `${at + i + 2}. ${plain(next.text) || 'No text yet'}`.slice(0, 60)]), ['end', 'The end']];
  const ops = opsFor(q.type);
  const rules = q.rules ?? [];
  const write = (next, paint = true) => {
    set(patch(id, { rules: next }));
    if (paint) box.replaceWith(jumps(find(id)));
  };
  const change = (i, more, paint) => write(find(id).rules.map((r, n) => (n === i ? { ...r, ...more } : r)), paint);
  const values = q.type === 'yesno' ? ['Yes', 'No'] : (q.options ?? []).map((o) => o.trim()).filter(Boolean);
  const first = () => values.find((v) => !rules.some((r) => r.value === v)) ?? values[0] ?? '';

  rules.forEach((r, i) => {
    let value = null;
    if (r.op !== 'any') {
      const listed = q.type === 'yesno' || q.options;
      value = listed
        ? select([...values.map((v) => [v, v]), ...(values.includes(r.value) ? [] : [[r.value, r.value ? `${r.value} (not a choice)` : 'Pick one']])], r.value, (v) => change(i, { value: v }))
        : h('input', { type: 'text', inputmode: 'decimal', value: r.value, 'aria-label': 'Number', oninput: (e) => change(i, { value: e.currentTarget.value }, false) });
      if (listed) value.setAttribute('aria-label', 'Answer');
      value.classList.add('in-field');
    }
    const op = select(ops.map((o) => [o, OPS[o]]), r.op, (o) => change(i, { op: o, value: o === 'any' ? undefined : r.value ?? first() }));
    const to = select(targets, r.to, (t) => change(i, { to: t }));
    op.setAttribute('aria-label', 'Comparison');
    to.setAttribute('aria-label', 'Go to');
    op.classList.add('in-field');
    to.classList.add('in-field');
    box.append(h('div', { class: 'jump-row', role: 'group', 'aria-label': `Jump ${i + 1}` }, h('span', {}, 'If the answer'), op, value, h('span', {}, 'go to'), to,
      h('button', { type: 'button', class: 'x', 'aria-label': `Remove jump ${i + 1}`, html: icon('cross'), onclick: () => write(rules.filter((_, n) => n !== i)) })));
  });
  box.append(h('button', {
    type: 'button', class: 'plain', disabled: rules.length >= LIMITS.rules,
    onclick: () => {
      const op = ops.length === 1 ? 'any' : ops[0];
      write([...rules, { op, ...(op === 'any' ? {} : { value: q.type === 'number' ? '1' : q.type === 'rating' ? String(q.max) : q.type === 'nps' ? '9' : first() }), to: 'end' }]);
      script.querySelector('.open .jumps .jump-row:last-of-type select')?.focus();
    },
  }, rules.length ? 'Add another jump' : 'Skip ahead depending on the answer'));
  return box;
}

// ── Tabs

const tabs = [...document.querySelectorAll('[role="tab"]')];

async function show(name, focus) {
  tab = name;
  desk.dataset.tab = name;
  tabs.forEach((b) => {
    const on = b.id === `t-${name}`;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  });
  window.scrollTo({ top: 0 });
  if (name === 'preview') playAll();
  if (name !== 'share') return;
  if (!share) {
    try {
      const { createShare } = await import('./share.js');
      share ??= createShare($('#share'), {
        get: () => ({ form, ...extras }),
        setTo: (to) => {
          extras = { ...extras, kept: { ...extras.kept, [to.type]: to.value } };
          set({ ...form, to });
        },
        setNotify: (notify) => { extras = { ...extras, notify }; set(form); },
        goTo: (id) => { show('questions'); if (id) open(id, { focus: true }); },
      });
    } catch {
      $('#share').replaceChildren(h('p', { class: 'bad' }, 'This part didn’t load. Check your connection, then press Share again.'));
      return;
    }
  }
  share.refresh();
}

tabs.forEach((b, i) => {
  b.addEventListener('click', () => show(b.id.slice(2)));
  b.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const shown = tabs.filter((t) => t.offsetParent !== null);
    show(shown[(shown.indexOf(b) + step + shown.length) % shown.length].id.slice(2), true);
  });
});
$('#toshare').addEventListener('click', () => show('share', true));
wide.addEventListener('change', () => {
  if (wide.matches && tab === 'preview') show('questions');
  play(0);
});

// ── The top bar

titleField.addEventListener('input', () => set({ ...form, title: titleField.value }));

$('#clear').addEventListener('click', () => {
  const before = { form, extras };
  extras = { notify: false, kept: {} };
  load(starter());
  clearTimeout(saving);
  saving = 0;
  keep = false;
  try { localStorage.removeItem(STORE); } catch { /* Nothing was stored. */ }
  $('#saved').textContent = 'Nothing saved';
  toast('Draft cleared from this browser.', 'Undo', () => {
    extras = before.extras;
    back(before.form, '');
  });
});

/** Moves a form from an older link or draft to today's two destinations. A Sheet is a webhook now, at the same address. */
function current(next) {
  if (next.to.type === 'sheet') return { ...next, to: { type: 'webhook', value: next.to.value } };
  return next.to.type === 'discord' ? { ...next, to: { type: 'none', value: '' } } : next;
}

/** Shows a different form, from the top. */
function load(next) {
  openId = '';
  titleField.value = next.title;
  form = next;
  draw();
  if (tab === 'share') share?.refresh();
  if (visible()) playAll();
  else chat.form = normalize(form);
}

/** Swaps the draft for a template or a link, and offers the old one back when it held real work. */
function swap(next, name, note = '') {
  const before = { form, extras };
  if (saving) save();
  const worked = JSON.stringify(normalize(form)) !== JSON.stringify(normalize(starter())) && JSON.stringify(normalize(form)) !== JSON.stringify(normalize(next));
  extras = { notify: false, kept: { [next.to.type]: next.to.value } };
  load(next);
  if (worked) {
    // Opening a link mustn't be able to destroy a draft, so the old one stays saved until something is changed here.
    clearTimeout(saving);
    saving = 0;
    keep = false;
    $('#saved').textContent = 'Not saved until you change it';
  } else save();
  if (tab !== 'questions' && wide.matches) show('questions');
  if (worked) {
    toast(`${name} opened in place of your draft.${note && ` ${note}`}`, 'Bring it back', () => {
      extras = before.extras;
      back(before.form, '');
    });
  } else if (note) toast(note);
}

async function template(slug) {
  const response = await fetch(new URL(`./data/${slug}.json`, import.meta.url));
  if (!response.ok) throw new Error();
  const next = await response.json();
  // Templates carry a title, so the person can see what they opened.
  swap(next, next.title || 'Template');
}

async function fromLink(state) {
  const [{ decode }, { isMine }] = await Promise.all([import('./codec.js'), import('./links.js')]);
  const next = await decode(state);
  const { to } = next;
  const known = isMine(to) || Object.values(extras.kept).includes(to.value);
  // Someone else's form would go on sending answers to them. A short link hides the address, so its copy never has one.
  if (isHidden(to) || !known) next.to = { type: 'none', value: '' };
  swap(current(next), 'Form', to.type === 'discord' ? 'New links can’t send to Discord, so choose a new place under Share. Links already shared still work.'
    : known ? '' : 'Choose where its answers go under Share.');
}

/** The form behind a pasted link of either kind. */
async function stateOf(text) {
  const { shortId, stateFrom } = await import('./codec.js');
  const id = shortId(text);
  if (!id) return stateFrom(text);
  const response = await fetch(`/f/${id}`).catch(() => null);
  const page = new DOMParser().parseFromString(response?.ok ? await response.text() : '', 'text/html');
  if (!page.body.dataset.state) throw new Error(response?.status === 404 ? 'That form isn’t here any more.' : 'That link didn’t load. Check your connection and try again.');
  return page.body.dataset.state;
}

$('#starts').addEventListener('click', async (e) => {
  const button = e.target.closest('[data-slug]');
  if (!button) return;
  try {
    await template(button.dataset.slug);
    $('#starts').open = false;
    window.scrollTo({ top: 0 });
  } catch {
    toast('That template didn’t load. Check your connection and try again.');
  }
});

$('#paste').addEventListener('submit', async (e) => {
  e.preventDefault();
  const bad = $('#linkbad');
  bad.hidden = true;
  try {
    await fromLink(await stateOf($('#link').value));
    $('#link').value = '';
    $('#starts').open = false;
    window.scrollTo({ top: 0 });
  } catch (error) {
    bad.textContent = error.message;
    bad.hidden = false;
  }
});

async function fromHash() {
  const [, name, value] = /^#(t|edit)=(.+)$/.exec(location.hash) ?? [];
  if (!name) return false;
  history.replaceState(null, '', location.pathname);
  try {
    if (name === 't') await template(value.replace(/[^\w-]/g, ''));
    else await fromLink(value);
    return true;
  } catch {
    toast(name === 't' ? 'That template didn’t load.' : 'That form link is damaged, so your draft is unchanged.');
    return false;
  }
}

window.addEventListener('hashchange', fromHash);

const draft = saved();
if (draft) {
  form = current({ ...starter(), ...draft.form });
  extras = { notify: Boolean(draft.notify), kept: { webhook: draft.kept?.sheet, ...draft.kept } };
}
titleField.value = form.title;
draw();
if (!await fromHash() && visible()) playAll();
desk.dataset.ready = '';
