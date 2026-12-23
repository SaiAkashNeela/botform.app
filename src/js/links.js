// The builder's side of worker/: short links, and confirming the address answers are emailed to.
// What it remembers stays in this browser: the key that deletes each link, and the proof for each confirmed address.
import { pack } from './codec.js';
import { hash } from './engine.js';
import { normalize } from './schema.js';

const LINKS = 'botform.links';
const VERIFIED = 'botform.verified';
const HOOKS = 'botform.webhooks';

function recall(name) {
  try {
    const kept = JSON.parse(localStorage.getItem(name));
    return kept && typeof kept === 'object' ? kept : {};
  } catch {
    return {};
  }
}

function keep(name, value) {
  try { localStorage.setItem(name, JSON.stringify(value)); } catch { /* Storage is off, so it lasts as long as the page. */ }
  memory[name] = value;
}

const memory = { [LINKS]: recall(LINKS), [VERIFIED]: recall(VERIFIED), [HOOKS]: recall(HOOKS) };

/** Throws an Error whose message can be shown, with the Worker's own word for the problem in `code`. */
async function call(method, path, body) {
  let response;
  try {
    response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(20000) });
  } catch {
    throw Object.assign(new Error('Couldn’t reach BotForm. Check your connection and try again.'), { code: 'offline' });
  }
  const result = await response.json().catch(() => ({}));
  if (response.ok) return result;
  throw Object.assign(new Error(result.say ?? 'Something went wrong on our side. Try again in a minute.'), { code: result.error ?? 'broken' });
}

// ── Short links

// The form itself is the label, so sharing the same form again finds the link it already has.
const label = (form) => hash(JSON.stringify(pack(normalize(form))));

export const linkFor = (form) => memory[LINKS][label(form)]?.id ?? '';

/** Every short link made here, newest first: { label, id, title, made }. */
export const allLinks = () => Object.entries(memory[LINKS]).map(([key, link]) => ({ label: key, ...link })).sort((a, b) => b.made - a.made);

export async function shorten(form, state) {
  const { id, deleteKey } = await call('POST', '/api/links', { payload: state });
  keep(LINKS, { ...memory[LINKS], ...recall(LINKS), [label(form)]: { id, deleteKey, title: form.title, made: Date.now() } });
  return id;
}

export async function unshorten(key) {
  const { id, deleteKey } = memory[LINKS][key];
  await call('DELETE', `/api/links/${id}`, { deleteKey });
  const { [key]: gone, ...rest } = { ...memory[LINKS], ...recall(LINKS) };
  keep(LINKS, rest);
}

// ── Confirmed addresses

const tidy = (email) => email.trim().toLowerCase();

export const proofFor = (email) => memory[VERIFIED][tidy(email)];

export function forgetProof(email) {
  const { [tidy(email)]: gone, ...rest } = { ...memory[VERIFIED], ...recall(VERIFIED) };
  keep(VERIFIED, rest);
}

export const sendCode = (email, turnstile) => call('POST', '/api/verify', { email, turnstile });

export async function confirm(email, code) {
  const { sig } = await call('POST', '/api/confirm', { email, code });
  keep(VERIFIED, { ...memory[VERIFIED], ...recall(VERIFIED), [tidy(email)]: sig });
  return sig;
}

// ── Whose destination is it?

/** Webhooks typed in this browser, newest last. */
export function rememberHook(url) {
  const { [url]: again, ...rest } = { ...memory[HOOKS], ...recall(HOOKS) };
  keep(HOOKS, Object.fromEntries([...Object.entries(rest), [url, 1]].slice(-30)));
}

/** Whether this browser set up the place a form sends to. Anyone can put any destination in a form link. */
export function isMine({ type, value, sig }) {
  if (type === 'none') return true;
  return type === 'email' ? Boolean(sig) && proofFor(value) === sig : Object.hasOwn(memory[HOOKS], value);
}

let script;

/** Cloudflare's check that a person is asking. Fetched the first time someone needs a code, and never before. */
export async function humanCheck(box, sitekey) {
  script ??= new Promise((done, fail) => {
    const tag = document.createElement('script');
    tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    tag.onload = done;
    tag.onerror = () => { script = undefined; tag.remove(); fail(); };
    document.head.append(tag);
  });
  const trouble = () => new Error('The check that you’re a person didn’t load. An ad blocker can cause that. Try again.');
  await script.catch(() => { throw trouble(); });
  return new Promise((done, fail) => {
    const widget = window.turnstile.render(box, {
      sitekey,
      action: 'verify',
      theme: 'light',
      appearance: 'interaction-only',
      size: box.clientWidth < 300 ? 'compact' : 'flexible',
      callback: (token) => { done(token); setTimeout(() => window.turnstile.remove(widget)); },
      'error-callback': () => { fail(trouble()); setTimeout(() => window.turnstile.remove(widget)); return true; },
      'unsupported-callback': () => fail(new Error('This browser can’t run the check that you’re a person. Try another one.')),
    });
  });
}
