// Shared page behaviour: element helper, file panel, editor, repeating rows, state in the URL hash.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'spellcheck') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

const size = (text) => {
  const b = new Blob([text]).size;
  return b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;
};

// ── Copy and download ───────────────────────────────────────────

const flashing = new WeakMap();
function flash(btn, text) {
  const timer = flashing.get(btn);
  if (timer) clearTimeout(timer.id);
  const label = timer?.label ?? [...btn.childNodes];
  btn.style.minWidth = `${btn.offsetWidth}px`;
  btn.textContent = text;
  flashing.set(btn, { label, id: setTimeout(() => { btn.replaceChildren(...label); btn.style.minWidth = ''; flashing.delete(btn); }, 1400) });
}

export async function copy(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = h('textarea', { value: text, className: 'vh' });
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    btn.focus();
    if (!ok) return flash(btn, 'Blocked');
  }
  flash(btn, 'Copied');
}

export function download(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Publish the height of a bar stuck to the bottom, so whatever gets focus scrolls clear of it. */
export const reserve = (bar) => new ResizeObserver(() => document.documentElement.style.setProperty('--dock', `${bar.offsetHeight}px`)).observe(bar);

// ── File panel ──────────────────────────────────────────────────

const RANK = { info: 1, hit: 1, warn: 2, error: 3 };
const MAX_LINES = 400;

/** Worst issue per line number. */
function marksOf(issues) {
  const marks = {};
  for (const i of issues) if (i.line && i.level !== 'info' && RANK[i.level] > (RANK[marks[i.line]] ?? 0)) marks[i.line] = i.level;
  return marks;
}

export function verdictOf(issues) {
  const errors = issues.filter((i) => i.level === 'error').length;
  const warns = issues.filter((i) => i.level === 'warn').length;
  const notes = issues.length - errors - warns;
  const words = [errors && plural(errors, 'error'), warns && plural(warns, 'warning')].filter(Boolean).join(', ') || 'Valid';
  return { level: errors ? 'error' : warns ? 'warn' : 'ok', words: notes ? `${words}, ${plural(notes, 'note')}` : words };
}

const issueItem = (i) => h('li', { className: i.level }, h('b', {}, i.line ? `L${i.line}` : '–'), h('span', {}, i.msg));
const paintLine = (tokens) => tokens.map(([c, t]) => h('span', { className: c }, t));

export function filePanel(root, { tint, ghost = '', type } = {}) {
  const at = (name) => $(`[data-${name}]`, root);
  const [name, verdict, sizeEl, body, list, copyBtn, dlBtn, expand] = ['name', 'verdict', 'size', 'body', 'issues', 'copy', 'dl', 'expand'].map(at);
  let current = { name: name.textContent, text: '', type };
  let shown = null;
  reserve(root);
  /** Bring the first line that changed into view: the phone dock only has room for three. */
  const follow = (lines) => {
    if (shown) {
      const i = lines.findIndex((l, n) => l !== shown[n]);
      const row = body.children[i];
      if (row) {
        const top = row.offsetTop - body.offsetTop;
        if (top < body.scrollTop || top + row.offsetHeight > body.scrollTop + body.clientHeight) body.scrollTop = top - row.offsetHeight;
      }
    }
    shown = lines;
  };

  copyBtn.addEventListener('click', () => copy(current.text, copyBtn));
  dlBtn.addEventListener('click', () => download(current.name, current.text, current.type));
  expand.addEventListener('click', () => {
    const open = root.classList.toggle('open');
    $('.w', expand).textContent = open ? 'Collapse' : 'Expand';
    $('.n', expand).textContent = open ? 'Less' : 'More';
    expand.setAttribute('aria-expanded', open);
  });

  const setVerdict = (level, words) => {
    if (verdict.textContent !== words) verdict.textContent = words; // live region: only speak on change
    verdict.dataset.v = level;
  };
  const setName = (next) => {
    if (name.textContent === next) return;
    name.textContent = next;
    $('.vh', dlBtn).textContent = ` ${next}`;
    body.setAttribute('aria-label', `${next} contents`);
  };

  return {
    /** Show a generated file. preview caps what is painted for huge files; text is what gets copied. */
    show({ name: file = current.name, text, issues = [], tint: t = tint, ghost: g = ghost, type: mime = type, note }) {
      current = { name: file, text, type: mime };
      setName(file);
      const empty = !text;
      const lines = (empty ? g : text).replace(/\n$/, '').split('\n', MAX_LINES + 1);
      const marks = empty ? {} : marksOf(issues);
      const more = lines.length > MAX_LINES;
      if (more) lines.pop();
      body.classList.toggle('ghost', empty);
      body.replaceChildren(...lines.map((l, i) => {
        const row = h('div', { className: 'ln' }, h('span', {}, paintLine(t(l))));
        row.dataset.n = i + 1;
        if (marks[i + 1]) row.dataset.m = marks[i + 1];
        return row;
      }), ...(more ? [h('p', { className: 'file-w' }, `Preview stops at line ${MAX_LINES}. Copy and Download give you the whole file.`)] : []));
      follow(lines);
      copyBtn.disabled = dlBtn.disabled = empty;
      copyBtn.hidden = dlBtn.hidden = false;
      const v = verdictOf(issues);
      if (empty) setVerdict('idle', 'Example, waiting for your input');
      else setVerdict(v.level, v.words);
      const count = empty ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
      sizeEl.textContent = empty ? '' : note ?? `${plural(count, 'line')}, ${size(text)}`;
      list.replaceChildren(...(empty ? [] : issues.map(issueItem)));
    },
    /** Nothing usable came out, but there is something to say about the input. */
    fail(issues) {
      const v = verdictOf(issues);
      setVerdict(v.level, v.words);
      list.replaceChildren(...issues.map(issueItem));
    },
    /** Show what was understood from a pasted file. */
    report({ name: file = current.name, text, issues, facts }) {
      setName(file);
      copyBtn.hidden = dlBtn.hidden = true;
      body.classList.remove('ghost');
      sizeEl.textContent = text ? size(text) : '';
      list.replaceChildren();
      if (!text.trim()) {
        setVerdict('idle', 'Nothing to check yet');
        body.replaceChildren(h('p', { className: 'rep-0' }, 'Paste a file on the left and the findings show up here.'));
        return;
      }
      const v = verdictOf(issues);
      setVerdict(v.level, v.words);
      body.replaceChildren(
        h('dl', { className: 'rep' }, facts.map(([k, val]) => h('div', {}, h('dt', {}, k), h('dd', {}, val)))),
        h('ul', { className: 'issues' }, issues.map(issueItem)),
      );
    },
  };
}

// ── Editor ──────────────────────────────────────────────────────

export function editor(root, { tint, change }) {
  const area = $('textarea', root);
  const [back, nums] = $$('.ed-in', root);
  const paint = (marks = {}) => {
    const lines = area.value.split('\n');
    const shown = lines.slice(0, 3000);
    back.replaceChildren(...shown.map((l, i) => {
      const row = h('div', { className: 'ed-ln' }, h('span', {}, paintLine(tint(l))));
      if (marks[i + 1] === 'hit') row.dataset.m = 'hit';
      return row;
    }));
    nums.replaceChildren(...shown.map((_, i) => {
      const num = h('i', {}, String(i + 1));
      if (marks[i + 1]) num.dataset.m = marks[i + 1];
      return num;
    }));
  };
  const sync = () => {
    back.style.transform = `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`;
    nums.style.transform = `translateY(${-area.scrollTop}px)`;
  };
  area.addEventListener('scroll', sync, { passive: true });
  area.addEventListener('input', () => { change(area.value); sync(); });
  return {
    get value() { return area.value; },
    set value(v) { area.value = v; },
    mark: (issues) => paint(marksOf(issues)),
    markLine: (issues, n) => paint({ ...marksOf(issues), ...(n ? { [n]: 'hit' } : {}) }),
    reveal(n) {
      const lh = back.firstElementChild?.offsetHeight ?? 20;
      const top = (n - 1) * lh;
      if (top < area.scrollTop || top > area.scrollTop + area.clientHeight - 2 * lh) area.scrollTop = Math.max(0, top - area.clientHeight / 2);
      sync();
    },
  };
}

// ── Repeating rows ──────────────────────────────────────────────

const X = 'M2 2l10 10M12 2L2 12';
export function removeButton(label, onclick) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ d: X, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 })) path.setAttribute(k, v);
  svg.append(path);
  return h('button', { type: 'button', className: 'btn x', 'aria-label': label, onclick }, svg);
}

let uid = 0;
/** Input bound to obj[key]. */
export function bound(obj, key, { label, change, tag = 'input', options, className = 'in m', ...rest }) {
  const el = h(tag, { className, name: `f${uid++}`, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', ...rest },
    options?.map(([v, t]) => h('option', { value: v }, t)));
  el.value = obj[key];
  el.addEventListener('input', () => { obj[key] = el.value; change(); });
  return el;
}

/** Keep a box in step with an array. row(item, removeButton, index) returns an element. */
export function repeat(box, items, { row, blank, addLabel, itemLabel, change, max = 200 }) {
  const paint = (focus) => {
    if (!items.length) items.push(blank());
    const rows = items.map((item, i) => row(item, removeButton(`Remove ${itemLabel} ${i + 1}`, () => {
      items.splice(i, 1);
      paint(Math.max(0, i - 1));
      change();
    }), i));
    const add = h('button', { type: 'button', className: 'btn bare add', disabled: items.length >= max, onclick: () => {
      items.push(blank());
      paint(items.length - 1);
      change();
    } }, addLabel);
    box.replaceChildren(...rows, add);
    if (focus === undefined) return;
    add.scrollIntoView({ block: 'nearest' }); // the button first: if both do not fit, the field wins
    rows[focus]?.querySelector('input, select, textarea')?.focus();
  };
  paint();
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A repeating list of single text values. */
export function repeatText(box, items, { label, addLabel, placeholder, change, type = 'text', inputmode }) {
  return repeat(box, items, {
    blank: () => '',
    addLabel,
    itemLabel: label,
    change,
    row: (value, remove, i) => {
      const holder = { v: value };
      return h('div', { className: 'line' }, bound(holder, 'v', { label: `${label} ${i + 1}`, placeholder, type, inputmode, change: () => { items[i] = holder.v; change(); } }), remove);
    },
  });
}

/**
 * Two-way binding for inputs written in the page: data-k="key" holds a value,
 * data-on="word" puts the word in state.on. Returns a function that copies state to the inputs.
 */
export function fields(st, change) {
  const els = $$('[data-k], [data-on]');
  for (const el of els) {
    el.addEventListener('input', () => {
      const { k, on } = el.dataset;
      if (on) st.state.on = el.checked ? [...st.state.on, on] : st.state.on.filter((x) => x !== on);
      else st.state[k] = el.type === 'checkbox' ? el.checked : el.value;
      change();
    });
  }
  return () => {
    for (const el of els) {
      const value = st.state[el.dataset.k];
      if (el.dataset.on) el.checked = st.state.on.includes(el.dataset.on);
      else if (el.type === 'checkbox') el.checked = value;
      else if (el.type === 'radio') el.checked = el.value === value;
      else {
        el.value = value;
        if (el.tagName === 'SELECT' && el.selectedIndex < 0) { // a link can carry a value that is not on the list
          el.selectedIndex = 0;
          st.state[el.dataset.k] = el.value;
        }
      }
    }
  };
}

/** Show the parts of the page that belong to the current mode. */
export const showMode = (mode) => $$('[data-mode]').forEach((el) => { el.hidden = el.dataset.mode !== mode; });

// ── State in the URL hash ───────────────────────────────────────

const PREFIX = '#s=';
const MAX_HASH = 12000;

/** Force untrusted data into the shape of a template. The first array element is the template for all of them. */
export function fit(value, shape) {
  if (Array.isArray(shape)) return Array.isArray(value) ? value.slice(0, 500).map((v) => fit(v, shape[0])) : [];
  if (shape && typeof shape === 'object') return Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, value && Object.hasOwn(value, k) ? fit(value[k], s) : structuredClone(s)]));
  return typeof value === typeof shape ? value : shape;
}

export function encodeState(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeState(code) {
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}

/**
 * State lives in one plain object, mirrored to the hash.
 * shape describes the data (see fit), defaults() returns the starting point.
 */
export function store(shape, defaults) {
  let timer;
  let state = defaults();
  if (location.hash.startsWith(PREFIX)) {
    try {
      state = fit(decodeState(location.hash.slice(PREFIX.length)), shape);
    } catch {
      state = defaults(); // a damaged link opens the empty form
    }
  }
  addEventListener('hashchange', () => { if (location.hash.startsWith(PREFIX)) location.reload(); });
  const write = () => {
    clearTimeout(timer);
    const code = same(state, defaults()) ? '' : PREFIX + encodeState(state);
    const fits = code.length <= MAX_HASH;
    history.replaceState(null, '', location.pathname + (fits ? code : ''));
    return fits;
  };
  return {
    get state() { return state; },
    save() { clearTimeout(timer); timer = setTimeout(write, 400); },
    replace(next) { state = next; write(); },
    write,
  };
}

/** Wire the Example, Reset and Copy link buttons above a form. Reset can be undone until the next edit. */
export function actions(st, { example, defaults, paint }) {
  $('[data-act="example"]')?.addEventListener('click', () => { st.replace(example()); paint(); });
  const reset = $('[data-act="reset"]');
  let before = null;
  const settle = () => { before = null; reset.textContent = 'Reset'; };
  reset.addEventListener('click', () => {
    if (before) {
      st.replace(before);
      settle();
    } else if (!same(st.state, defaults())) {
      before = st.state;
      st.replace(defaults());
      reset.textContent = 'Undo reset';
    }
    paint();
  });
  $('.form').addEventListener('input', () => { if (before) settle(); });
  const link = $('[data-act="link"]');
  link.addEventListener('click', () => (st.write() ? copy(location.href, link) : flash(link, 'Too long')));
}
