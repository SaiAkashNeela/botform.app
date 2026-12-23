// The conversation as pure functions of (form, answers). No DOM, no clock.
// answers is a plain object of question id → value; null means "skipped".
import { isEmail, webUrl } from './schema.js';

const has = (answers, id) => Object.hasOwn(answers, id);

export const isAnswered = (value) => value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && !value.length);

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

function matches(rule, value) {
  if (rule.op === 'any') return true;
  if (!isAnswered(value)) return false;
  if (rule.op === 'gte') return Number(value) >= Number(rule.value);
  if (rule.op === 'lte') return Number(value) <= Number(rule.value);
  const hit = Array.isArray(value) ? value.some((v) => same(v, rule.value)) : same(value, rule.value);
  return rule.op === 'is' ? hit : !hit;
}

/** Where the chat goes after question `index` was answered with `value`: another index, or form.qs.length for the end. */
export function nextIndex(form, index, value) {
  const end = form.qs.length;
  for (const rule of form.qs[index].rules ?? []) {
    if (!matches(rule, value)) continue;
    const to = rule.to === 'end' ? end : form.qs.findIndex((q) => q.id === rule.to);
    if (to > index) return to;
  }
  return index + 1;
}

/**
 * Replays the answers from the top.
 * path: the question ids met so far, in order, including the one being asked now.
 * at: the id waiting for an answer, or 'end'.
 */
export function walk(form, answers) {
  const path = [];
  let i = 0;
  while (i < form.qs.length) {
    const q = form.qs[i];
    path.push(q.id);
    if (q.type === 'say') i = nextIndex(form, i, null);
    else if (has(answers, q.id)) i = nextIndex(form, i, answers[q.id]);
    else return { path, at: q.id };
  }
  return { path, at: 'end' };
}

/** Stores one answer. Answers further along survive only while the path still reaches them. */
export function setAnswer(form, answers, id, value) {
  const next = { ...answers, [id]: value };
  const { path } = walk(form, next);
  return Object.fromEntries(Object.entries(next).filter(([key]) => path.includes(key)));
}

/** "3 of 7". The total assumes no conditional jumps ahead, so it settles as the chat goes on. */
export function progress(form, answers) {
  const { path, at } = walk(form, answers);
  const asks = (id) => form.qs.find((q) => q.id === id)?.type !== 'say';
  const met = path.filter(asks);
  const done = at === 'end' ? met.length : met.length - 1;
  let ahead = 0;
  if (at !== 'end') {
    let i = form.qs.findIndex((q) => q.id === at);
    ahead = 1;
    // Unconditional jumps are certain, so they count; conditional ones are not known yet.
    for (;;) {
      const sure = form.qs[i].rules?.[0]?.op === 'any';
      i = sure ? nextIndex(form, i, null) : i + 1;
      if (i >= form.qs.length) break;
      if (form.qs[i].type !== 'say') ahead += 1;
    }
  }
  return { done, total: done + ahead };
}

const PLAIN_NUMBER = /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;

function parseNumber(raw) {
  const text = String(raw).trim().replace(/[\s  ']/g, '');
  // 1,250 and 12,34,567 group with commas, 1.250,50 groups with dots; 3,5 and 0,125 use the comma as the decimal mark.
  const grouped = /^[+-]?[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/.test(text) ? text.replace(/,/g, '')
    : /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(text) ? text.replace(/\./g, '').replace(',', '.')
      : text.replace(',', '.');
  return PLAIN_NUMBER.test(grouped) ? Number(grouped) : NaN;
}

const TEXT_MAX = { text: 500, long: 5000, email: 254, phone: 40, url: 1000, number: 40 };

export const maxLength = (type) => TEXT_MAX[type] ?? 500;

const isRealDate = (text) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return date.getUTCMonth() === +m[2] - 1 && date.getUTCDate() === +m[3];
};

/** Checks one answer. Returns { ok: true, value } with a tidied value, or { ok: false, say } in the bot's voice. */
export function check(q, raw) {
  const no = (say) => ({ ok: false, say });
  if (q.type === 'multi') {
    const list = (Array.isArray(raw) ? raw : [raw]).map((v) => String(v ?? '').trim()).filter(Boolean);
    if (!list.length) return q.required ? no('Pick at least one for me.') : { ok: true, value: null };
    if (!q.other && list.some((v) => !q.options.includes(v))) return no('Please pick from the choices below.');
    return { ok: true, value: [...new Set(list)].map((v) => v.slice(0, 500)) };
  }
  const text = String(raw ?? '').trim();
  if (!text) return q.required ? no('I need an answer to this one before we move on.') : { ok: true, value: null };
  if (TEXT_MAX[q.type] && text.length > TEXT_MAX[q.type]) return no(`That’s a little long. Could you keep it under ${TEXT_MAX[q.type]} characters?`);

  switch (q.type) {
    case 'email':
      return isEmail(text) ? { ok: true, value: text } : no(text.includes('@') ? 'That email looks unfinished. Mind checking it?' : 'Emails need an @ in them. Mind checking that?');
    case 'phone': {
      const digits = text.replace(/\D/g, '').length;
      if (/[^\p{Nd}\s().+/x#-]/iu.test(text)) return no('Just the number, please. Digits, spaces and a + are fine.');
      const count = digits || [...text].filter((c) => /\p{Nd}/u.test(c)).length;
      return count >= 6 && count <= 18 ? { ok: true, value: text } : no(count < 6 ? 'That number looks short. Is it complete?' : 'That number looks too long. Mind checking it?');
    }
    case 'number': {
      const n = parseNumber(text);
      if (!Number.isFinite(n)) return no('I was hoping for a number there.');
      if (q.min !== undefined && n < q.min) return no(`It needs to be ${q.min} or more.`);
      if (q.max !== undefined && n > q.max) return no(`It needs to be ${q.max} or less.`);
      return { ok: true, value: n };
    }
    case 'url': {
      const url = webUrl(/^[a-z][a-z\d+.-]*:(?!\d)/i.test(text) ? text : `https://${text}`);
      return url && !/\s/.test(text) ? { ok: true, value: url } : no('I couldn’t read that as a link. Something like example.com works.');
    }
    case 'choice':
      return q.other || q.options.includes(text) ? { ok: true, value: text.slice(0, 500) } : no('Please pick one of the choices below.');
    case 'yesno':
      return text === 'Yes' || text === 'No' ? { ok: true, value: text } : no('Just a yes or a no for this one.');
    case 'rating':
    case 'nps': {
      const n = Number(text);
      const low = q.type === 'nps' ? 0 : 1;
      const high = q.type === 'nps' ? 10 : q.max;
      return Number.isInteger(n) && n >= low && n <= high ? { ok: true, value: n } : no(`Pick a number from ${low} to ${high}.`);
    }
    case 'date':
      return isRealDate(text) ? { ok: true, value: text } : no('I couldn’t find that date on the calendar.');
    default:
      return { ok: true, value: text };
  }
}

/** An answer as a person would read it. */
export function display(q, value, locale) {
  if (!isAnswered(value)) return 'Skipped';
  if (Array.isArray(value)) return value.join(', ');
  if (q.type === 'date') {
    const [y, m, d] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  }
  if (q.type === 'rating') return `${value} out of ${q.max}`;
  return String(value);
}

const firstWord = (text) => text.trim().split(/\s+/)[0] ?? '';

/**
 * Fills {Name}-style slots from earlier answers. {Name|friend} gives a fallback.
 * An empty slot takes its leading comma and space along: "Hi, {Name}!" becomes "Hi!".
 * {Name} uses the first word of a name; {Name:full} keeps all of it.
 */
export function pipe(form, answers, text) {
  return String(text ?? '').replace(/(,?[ \t]*)\{([^{}|:]+)(:full)?(?:\|([^{}]*))?\}/g, (all, lead, rawKey, full, fallback) => {
    const key = rawKey.trim().toLowerCase();
    const q = form.qs.find((item) => item.key?.toLowerCase() === key);
    if (!q) return all;
    const value = answers[q.id];
    if (!isAnswered(value)) return fallback ? lead + fallback : '';
    const shown = display(q, value);
    return lead + (key === 'name' && !full ? firstWord(shown) : shown);
  });
}

/** Blank lines split one message into several bubbles. */
export const bubbles = (text) => String(text ?? '').split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);

/** Small, stable, non-cryptographic hash (cyrb53) used to tell one version of a form from another. */
export function hash(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// Ids differ between a draft and its link, so positions stand in for them.
export const formId = (form) => {
  const at = new Map(form.qs.map((q, i) => [q.id, i]));
  return hash(JSON.stringify([form.title, form.qs.map(({ id, rules = [], ...q }) => [q, rules.map((r) => ({ ...r, to: at.get(r.to) ?? r.to }))])]));
};

/** The answers in question order, keyed by column name. Questions a jump passed over are left out. */
export function collect(form, answers) {
  const { path } = walk(form, answers);
  return Object.fromEntries(form.qs
    .filter((q) => q.type !== 'say' && path.includes(q.id) && has(answers, q.id))
    .map((q) => [q.key, answers[q.id] ?? '']));
}

/** Plain text for "copy your answers", email and Discord. */
export function summary(form, answers) {
  const { path } = walk(form, answers);
  return form.qs
    .filter((q) => q.type !== 'say' && path.includes(q.id) && has(answers, q.id))
    .map((q) => ({ key: q.key, text: display(q, answers[q.id]) }));
}
