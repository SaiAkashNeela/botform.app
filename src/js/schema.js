// form.v1: what a form is, and what makes one valid. Pure, shared by every page and by the build.

export const VERSION = 1;

export const TYPES = {
  text: 'Short text',
  long: 'Long text',
  email: 'Email',
  phone: 'Phone',
  number: 'Number',
  url: 'Link',
  choice: 'Pick one',
  multi: 'Pick several',
  yesno: 'Yes or no',
  rating: 'Rating',
  nps: '0 to 10 score',
  date: 'Date',
  say: 'Just say something',
};

export const COLORS = {
  viridian: 'Viridian',
  cobalt: 'Cobalt',
  rose: 'Rose',
  clay: 'Clay',
  ochre: 'Ochre',
  moss: 'Moss',
  sea: 'Sea',
  graphite: 'Graphite',
};

// is/not compare text; gte/lte compare numbers; any matches whatever was answered, even a skip.
export const OPS = { is: 'is', not: 'is not', gte: 'is at least', lte: 'is at most', any: 'is anything' };

// The builder offers email and webhook. Sheet and discord are older kinds that shared links still use, so they stay.
export const DESTINATIONS = ['none', 'sheet', 'discord', 'email', 'webhook'];

export const LIMITS = { questions: 60, options: 40, text: 600, option: 120, key: 60, title: 90, name: 24, message: 900, url: 600, rules: 12, hook: 1000 };

const hasOptions = (type) => type === 'choice' || type === 'multi';

/** Comparisons that make sense for a question of this type. */
export function opsFor(type) {
  if (type === 'number' || type === 'rating' || type === 'nps') return ['gte', 'lte', 'is', 'any'];
  if (type === 'choice' || type === 'yesno' || type === 'multi') return ['is', 'not', 'any'];
  return ['any'];
}

const clip = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max).trim();
const line = (value, max) => clip(String(value ?? '').replace(/\s+/g, ' '), max);

const STOP = new Set('a an the is are was were do does did you your yours we us our i me my of to in on at for with and or be would will can could should have has had this that it its if there what which who whom how when where why please tell let know like about any'.split(' '));

/** A short column name drawn from the question: "How big is your team?" gives "Big team". */
export function suggestKey(text, type = 'text') {
  if (type === 'email') return 'Email';
  if (type === 'phone') return 'Phone';
  const plain = String(text ?? '').replace(/\{[^}]*\}/g, ' ');
  const lower = plain.toLowerCase();
  if (type === 'text' && /\bnames?\b|call you/.test(lower) && !/company|business|team|pet|event|project/.test(lower)) return 'Name';
  const lastAsk = plain.split(/(?<=[.!?…])\s+/).filter((s) => s.trim()).at(-1) ?? plain;
  const words = lastAsk.replace(/[’']s\b/g, '').replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !STOP.has(w.toLowerCase())).slice(0, 4);
  const picked = (kept.length ? kept : words.slice(0, 4)).join(' ');
  if (!picked) return { date: 'Date', rating: 'Rating', nps: 'Score', url: 'Link', number: 'Number' }[type] ?? 'Answer';
  return line(picked[0].toUpperCase() + picked.slice(1), LIMITS.key);
}

/** Column names must be unique, or two answers would land in one cell. */
export function uniqueKey(key, taken) {
  const used = new Set([...taken].map((k) => k.toLowerCase()));
  if (!used.has(key.toLowerCase())) return key;
  for (let n = 2; ; n += 1) if (!used.has(`${key} ${n}`.toLowerCase())) return `${key} ${n}`;
}

// Google Workspace accounts get their domain in the path, in one of two places.
const SCRIPT_URL = /^https:\/\/script\.google\.com\/(?:a\/macros\/[a-z0-9.-]+|a\/[a-z0-9.-]+\/macros|macros)\/s\/[\w-]{20,200}\/exec$/i;
const DISCORD_URL = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/(\d{5,25})\/([\w-]{20,120})$/;
// Names that only mean something on someone's own network, and bare IP addresses.
const PRIVATE_HOST = /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example)$|^[\d.]+$|^\[/i;

// Kept in step with connect-src for /f/ and /build/ in _headers.
const DIRECT = [/^hooks\.zapier\.com$/];

export const isSheet = (url) => SCRIPT_URL.test(url);

/** An address answers may be posted to, or '' when it isn't one. */
export function hookUrl(value) {
  try {
    const url = new URL(value);
    // A name may end in a dot and still be the same name.
    const host = url.hostname.replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password || !host.includes('.') || PRIVATE_HOST.test(host)) return '';
    if (/(?:^|\.)botform\.app$/i.test(host)) return '';
    url.hash = '';
    return url.href.length <= LIMITS.hook ? url.href : '';
  } catch {
    return '';
  }
}

/**
 * How answers get to a webhook. 'sheet' and 'direct' go from the person's browser to the owner's app. Zapier documents
 * posting from a page. Make doesn't, and if its reply can't be read, an answer that arrived would look lost. n8n can be on
 * any address, and allowing those would open /f/ to the whole internet. So everything else goes through our Worker.
 */
export function hookRoute(url) {
  if (isSheet(url)) return 'sheet';
  return DIRECT.some((host) => host.test(new URL(url).hostname)) ? 'direct' : 'relay';
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@.]+(?:\.[^\s@.]+)+$/u;

export const isEmail = (value) => EMAIL.test(value) && value.length <= 254;

/** The same address with its domain as mail servers know it: müller.de becomes xn--mller-kva.de. */
export function plainEmail(email) {
  const at = email.lastIndexOf('@');
  try {
    return /^[\x21-\x7e]*$/.test(email) ? email : email.slice(0, at + 1) + new URL(`http://${email.slice(at + 1)}`).hostname;
  } catch {
    return email;
  }
}

// What the Worker signs once an address has been confirmed: 32 bytes as base64url. Email is only delivered with one.
const SIG = /^[\w-]{43}$/;

/** Stands in for the owner's address in short links, so people filling in the form can't read it. */
export const HIDDEN = { type: 'email', value: 'hidden@botform.invalid', sig: '0'.repeat(43) };
/** The same for a webhook that our Worker posts to: the page never needs its address. */
export const HIDDEN_HOOK = { type: 'webhook', value: 'https://hidden.example.com/' };
export const isHidden = (to) => to.value === HIDDEN.value || to.value === HIDDEN_HOOK.value;

/** A normalised http(s) address, or '' when the text isn't one. */
export function webUrl(value) {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') && !url.username ? url.href : '';
  } catch {
    return '';
  }
}

/**
 * Checks a pasted destination. Returns { ok, value } or { ok: false, why }.
 * Only hosts the /f/ page is allowed to talk to are accepted, so a form link can't post anywhere else.
 */
export function checkDestination(type, raw) {
  const value = String(raw ?? '').trim();
  if (type === 'none') return { ok: true, value: '' };
  if (!value) return { ok: false, why: '' };
  // The patterns below take seconds on a very long run of "/" or "?", so nothing long may reach them.
  if (value.length > 2 * LIMITS.hook) return { ok: false, why: 'That’s too long to be an address.' };
  if (type === 'sheet') {
    const bare = value.replace(/[?#].*$/, '').replace(/\/+$/, '');
    if (SCRIPT_URL.test(bare)) return { ok: true, value: bare };
    if (/\/dev$/.test(bare)) return { ok: false, why: 'That is the test address, which only works for you. Copy the Web app URL ending in /exec.' };
    if (/docs\.google\.com/.test(value)) return { ok: false, why: 'That is the Sheet itself. BotForm needs the Web app URL from the Apps Script window.' };
    if (/script\.google\.com/.test(value)) return { ok: false, why: 'That is the script editor. Use Deploy, then copy the Web app URL ending in /exec.' };
    return { ok: false, why: 'A Web app URL starts with https://script.google.com/macros/s/ and ends with /exec.' };
  }
  if (type === 'webhook') {
    // A Sheet's address has its own ways of going wrong, and its own advice.
    if (/^https:\/\/(?:docs|script)\.google\.com\//.test(value)) return checkDestination('sheet', value);
    if (DISCORD_URL.test(value.replace(/[?#].*$/, ''))) return { ok: false, why: 'Discord only takes messages in its own format. Send answers to Zapier, Make or n8n first, and on to Discord from there.' };
    if (/^http:/i.test(value)) return { ok: false, why: 'Webhook URLs have to start with https://' };
    const url = hookUrl(value);
    return url ? { ok: true, value: url } : { ok: false, why: 'That isn’t a complete webhook URL. It starts with https:// and anyone on the internet can reach it.' };
  }
  if (type === 'discord') {
    const match = DISCORD_URL.exec(value.replace(/[?#].*$/, ''));
    return match
      ? { ok: true, value: `https://discord.com/api/webhooks/${match[1]}/${match[2]}` }
      : { ok: false, why: 'A webhook URL starts with https://discord.com/api/webhooks/ followed by two long codes.' };
  }
  if (type === 'email') return isEmail(value) ? { ok: true, value } : { ok: false, why: 'That doesn’t look like a complete email address.' };
  return { ok: false, why: 'Unknown destination.' };
}

export const blankForm = () => ({
  v: VERSION,
  title: '',
  bot: { name: 'Pip', face: 'pip', color: 'viridian' },
  hello: '',
  bye: '',
  redirect: '',
  to: { type: 'none', value: '' },
  qs: [],
});

function normalizeQuestion(raw, i, ids, taken) {
  let id = /^[a-z][\w-]{0,15}$/i.test(raw.id ?? '') && raw.id !== 'end' ? raw.id : `q${i + 1}`;
  while (ids.has(id)) id = `${id}x`;
  ids.add(id);
  const q = { id, type: raw.type, text: clip(raw.text, LIMITS.text) };
  if (q.type === 'say') return q;

  const wanted = line(String(raw.key ?? '').replace(/[{}|:]/g, ' '), LIMITS.key) || suggestKey(q.text, q.type);
  q.key = uniqueKey(wanted, taken);
  taken.push(q.key);
  q.required = raw.required !== false;
  const hint = line(raw.hint, LIMITS.option);
  if (hint) q.hint = hint;

  if (hasOptions(q.type)) {
    q.options = [...new Set((Array.isArray(raw.options) ? raw.options : []).map((o) => line(o, LIMITS.option)).filter(Boolean))].slice(0, LIMITS.options);
    if (raw.other) q.other = true;
  }
  if (q.type === 'rating') q.max = Math.min(10, Math.max(3, Math.round(Number(raw.max)) || 5));
  if (q.type === 'rating' || q.type === 'nps') {
    for (const end of ['low', 'high']) {
      const label = line(raw[end], 40);
      if (label) q[end] = label;
    }
  }
  if (q.type === 'number') {
    for (const bound of ['min', 'max']) {
      const given = raw[bound] !== undefined && raw[bound] !== null && raw[bound] !== '';
      if (given && Number.isFinite(Number(raw[bound]))) q[bound] = Number(raw[bound]);
    }
  }
  return q;
}

/**
 * Turns anything (a decoded link, an old draft, a template file) into a well-formed form.
 * Bad pieces are dropped or trimmed instead of trusted. Throws only when there is no form at all.
 */
export function normalize(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.qs)) throw new Error('This is not a BotForm form.');
  if (input.v !== VERSION) throw new Error('This form was made with a different version of BotForm.');

  const ids = new Set();
  const taken = [];
  const kept = input.qs.filter((q) => q && Object.hasOwn(TYPES, q.type)).slice(0, LIMITS.questions);
  const qs = kept.map((raw, i) => normalizeQuestion(raw, i, ids, taken));

  // Jumps only ever go forward, so a form always ends.
  const at = new Map(qs.map((q, i) => [q.id, i]));
  qs.forEach((q, i) => {
    const allowed = opsFor(q.type);
    const rules = (Array.isArray(kept[i].rules) ? kept[i].rules : [])
      .filter((r) => r && allowed.includes(r.op) && (r.to === 'end' || at.get(r.to) > i))
      .filter((r) => r.op === 'any' || line(r.value, LIMITS.option) !== '')
      .slice(0, LIMITS.rules)
      .map((r) => (r.op === 'any' ? { op: 'any', to: r.to } : { op: r.op, value: line(r.value, LIMITS.option), to: r.to }));
    if (rules.length) q.rules = rules;
  });

  const type = DESTINATIONS.includes(input.to?.type) ? input.to.type : 'none';
  const dest = checkDestination(type, input.to?.value);
  return {
    v: VERSION,
    title: line(input.title, LIMITS.title),
    bot: {
      name: line(input.bot?.name, LIMITS.name) || 'Pip',
      face: /^[a-z]{1,16}$/.test(input.bot?.face ?? '') ? input.bot.face : 'pip',
      color: Object.hasOwn(COLORS, input.bot?.color ?? '') ? input.bot.color : 'viridian',
    },
    hello: clip(input.hello, LIMITS.message),
    bye: clip(input.bye, LIMITS.message),
    redirect: webUrl(line(input.redirect, LIMITS.url)),
    to: dest.ok ? { type, value: dest.value, ...(type === 'email' && SIG.test(input.to.sig ?? '') ? { sig: input.to.sig } : {}) } : { type: 'none', value: '' },
    qs,
  };
}

/** What still needs attention before sharing. Each item: { id?, level: 'stop' | 'warn', text }. */
export function problems(form) {
  const list = [];
  if (!form.qs.some((q) => q.type !== 'say')) list.push({ level: 'stop', text: 'Add at least one question.' });
  form.qs.forEach((q, i) => {
    const stop = (text) => list.push({ id: q.id, level: 'stop', text });
    if (!q.text) stop(`Question ${i + 1} has no text yet.`);
    if (hasOptions(q.type) && !q.options.length) stop(`Question ${i + 1} needs at least one choice.`);
    if (q.type === 'number' && q.min > q.max) stop(`Question ${i + 1}: the lowest number is above the highest.`);
  });
  if (form.to.type === 'none') list.push({ level: 'warn', text: 'You haven’t chosen where answers go, so people can only copy them and send them to you.' });
  return list;
}
