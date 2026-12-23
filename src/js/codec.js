// A form ⇄ the part of a link after the #. First character: 1 = deflated, 0 = plain. The rest is base64url.
import { normalize, VERSION } from './schema.js';

const TYPE_CODES = ['text', 'long', 'email', 'phone', 'number', 'url', 'choice', 'multi', 'yesno', 'rating', 'nps', 'date', 'say'];
const DEST_CODES = ['none', 'sheet', 'discord', 'email', 'webhook'];
const OP_CODES = ['is', 'not', 'gte', 'lte', 'any'];
const SHEET_PREFIX = 'https://script.google.com/';
const DISCORD_PREFIX = 'https://discord.com/api/webhooks/';

// A link longer than this still works in browsers, but some chat apps and email clients cut it.
export const COMFORTABLE_LENGTH = 2000;
const MAX_STATE = 60000;
const MAX_JSON = 300000;

/** Arrays by position instead of named fields: repeated names would cost more than the answers' worth. Never reorder. */
export function pack(form) {
  const at = new Map(form.qs.map((q, i) => [q.id, i]));
  const dest = form.to.type === 'sheet' ? form.to.value.slice(SHEET_PREFIX.length)
    : form.to.type === 'discord' ? form.to.value.slice(DISCORD_PREFIX.length) : form.to.value;
  const qs = form.qs.map((q) => {
    const extra = {};
    if (q.options) extra.o = q.options;
    if (q.other) extra.e = 1;
    if (q.hint) extra.h = q.hint;
    if (q.max !== undefined) extra.x = q.max;
    if (q.min !== undefined) extra.n = q.min;
    if (q.low) extra.l = q.low;
    if (q.high) extra.g = q.high;
    if (q.rules) extra.r = q.rules.map((r) => [OP_CODES.indexOf(r.op), r.to === 'end' ? -1 : at.get(r.to), ...(r.op === 'any' ? [] : [r.value])]);
    const row = [TYPE_CODES.indexOf(q.type), q.text];
    if (q.type !== 'say') row.push(q.key, q.required ? 1 : 0);
    if (Object.keys(extra).length) row.push(extra);
    return row;
  });
  return [VERSION, form.title, form.bot.name, form.bot.face, form.bot.color, form.hello, form.bye, form.redirect, DEST_CODES.indexOf(form.to.type), dest, qs, ...(form.to.sig ? [form.to.sig] : [])];
}

export function unpack(row) {
  if (!Array.isArray(row) || !Array.isArray(row[10])) throw new Error('This link is damaged.');
  const [v, title, name, face, color, hello, bye, redirect, destCode, dest, qs, sig] = row;
  const type = DEST_CODES[destCode] ?? 'none';
  const value = type === 'sheet' ? SHEET_PREFIX + dest : type === 'discord' ? DISCORD_PREFIX + dest : dest;
  return normalize({
    v, title, hello, bye, redirect,
    bot: { name, face, color },
    to: { type, value, sig },
    qs: qs.filter(Array.isArray).map((q, i) => {
      const say = TYPE_CODES[q[0]] === 'say';
      const extra = (say ? q[2] : q[4]) ?? {};
      return {
        id: `q${i + 1}`,
        type: TYPE_CODES[q[0]],
        text: q[1],
        key: say ? undefined : q[2],
        required: q[3] !== 0,
        options: extra.o, other: extra.e, hint: extra.h, max: extra.x, min: extra.n, low: extra.l, high: extra.g,
        rules: Array.isArray(extra.r) ? extra.r.filter(Array.isArray).map(([op, to, val]) => ({ op: OP_CODES[op], to: to === -1 ? 'end' : `q${to + 1}`, value: val })) : [],
      };
    }),
  });
}

function toBase64url(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const fromBase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function pump(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) throw new Error('This link holds more than a form can.');
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** form → link state. Falls back to uncompressed text where the browser can't deflate. */
export async function encode(form) {
  const bytes = new TextEncoder().encode(JSON.stringify(pack(normalize(form))));
  try {
    const small = await pump(bytes, new CompressionStream('deflate-raw'), Infinity);
    if (small.length < bytes.length) return `1${toBase64url(small)}`;
  } catch { /* No CompressionStream here; the plain form below works everywhere. */ }
  return `0${toBase64url(bytes)}`;
}

async function inflate(bytes) {
  let stream;
  try {
    stream = new DecompressionStream('deflate-raw');
  } catch {
    const { inflateRaw } = await import('./inflate.js');
    return inflateRaw(bytes, MAX_JSON);
  }
  return pump(bytes, stream, MAX_JSON);
}

/** link state → form. Throws an Error whose message can be shown to a person. */
export async function decode(state) {
  // Some apps wrap long links or percent-encode them on the way through.
  let text = String(state ?? '').replace(/^#/, '').replace(/\s+/g, '');
  if (text.includes('%')) {
    try { text = decodeURIComponent(text); } catch { /* keep as is; the check below will speak up */ }
  }
  if (!text) throw new Error('There’s no form in this link.');
  // Length first. Trimming the padding with a regex of its own takes seconds on a long run of "=".
  if (text.length > MAX_STATE) throw new Error('This link is damaged.');
  text = /^([01][\w-]+)=*$/.exec(text)?.[1];
  if (!text) throw new Error('This link is damaged.');
  let json;
  try {
    const bytes = fromBase64url(text.slice(1));
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(text[0] === '1' ? await inflate(bytes) : bytes));
  } catch {
    throw new Error('This link is incomplete or damaged.');
  }
  return unpack(json);
}

// 7 characters picked by the Worker. A form's own state is always much longer.
const SHORT = /^(?:https?:\/\/[^/?#]+)?\/f\/([A-Za-z0-9]{7})\/?(?:[?#].*)?$/;

/** The id in a short link, or '' when it isn't one. Also takes a bare path. */
export const shortId = (text) => SHORT.exec(String(text ?? '').trim())?.[1] ?? '';

/** Pulls the state out of a pasted form link, or returns '' when there is none. */
export function stateFrom(text) {
  const hash = String(text ?? '').trim().split('#')[1] ?? '';
  return hash.replace(/^edit=/, '');
}
