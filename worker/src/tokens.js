// Everything the Worker signs or makes up. Each signature names its purpose, so one can never be used as another.
const encoder = new TextEncoder();

export const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const sha256 = async (text) => b64url(await crypto.subtle.digest('SHA-256', encoder.encode(text)));

async function hmac(secret, text) {
  if (!secret) throw new Error('TOKEN_SECRET is missing');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}

/** Compares without stopping at the first difference, so timing says nothing about how close a guess was. */
export function same(a, b) {
  const x = encoder.encode(String(a));
  const y = encoder.encode(String(b));
  let off = x.length ^ y.length;
  for (let i = 0; i < y.length; i += 1) off |= (x[i] ?? 0) ^ y[i];
  return off === 0;
}

export const tidyEmail = (email) => String(email ?? '').trim().toLowerCase();

/** Proof that an address was confirmed. It lives in the form; the Worker keeps no list of addresses. */
export const ownerSig = async (env, email) => b64url(await hmac(env.TOKEN_SECRET, `owner:${tidyEmail(email)}`));

const WINDOW = 15 * 60 * 1000;

async function codeFor(env, email, window) {
  const [a, b, c, d] = await hmac(env.TOKEN_SECRET, `code:${tidyEmail(email)}|${window}`);
  return String((((a << 24) | (b << 16) | (c << 8) | d) >>> 0) % 1_000_000).padStart(6, '0');
}

export const code = (env, email, now) => codeFor(env, email, Math.floor(now / WINDOW));

/** Good for the 15 minutes it was made in and the 15 after that. */
export async function codeMatches(env, email, given, now) {
  const window = Math.floor(now / WINDOW);
  const [current, previous] = await Promise.all([codeFor(env, email, window), codeFor(env, email, window - 1)]);
  return same(given, current) | same(given, previous) ? true : false;
}

/** Stands for an owner in stop links. With the signature itself there, anyone the email is forwarded to could send them mail. */
export const ownerId = (sig) => sha256(`who:${sig}`);

/** Only someone who received an email from a form has the token that stops it. */
export const stopToken = async (env, who, form) => b64url(await hmac(env.TOKEN_SECRET, `stop:${who}:${form}`));

/** A visitor's network as an unreadable daily label, for counting. IPv6 counts by /64, which is one household. */
export async function visitor(env, ip, day) {
  // "::" stands for as many zero groups as are missing. Without them, part of the host would count as the network.
  const [head, tail] = ip.split('::').map((part) => part.split(':').filter(Boolean));
  const groups = tail ? [...head, ...new Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  const network = ip.includes(':') ? groups.slice(0, 4).join(':') : ip;
  return b64url(await hmac(env.TOKEN_SECRET, `ip:${day}:${network}`)).slice(0, 22);
}

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Random base62. Bytes above 247 are thrown away, because keeping them would favour the first few letters. */
export function randomId(length = 7) {
  let id = '';
  while (id.length < length) for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) if (byte < 248 && id.length < length) id += ALPHABET[byte % 62];
  return id;
}

export const randomKey = () => b64url(crypto.getRandomValues(new Uint8Array(24)));
