// Confirming an owner's address, and emailing them what people answered. Nothing said in a form is stored or logged.
import { decode, pack } from '../../src/js/codec.js';
import { isEmail } from '../../src/js/schema.js';
import { answerEmail, codeEmail, readAnswers } from './answers.js';
import { dayOf, endOfDay, ipOf, json, no, readJSON, Refusal, slowDown } from './http.js';
import { findLink, isConfirmed } from './links.js';
import { code, codeMatches, ownerSig, sha256, stopToken, tidyEmail, visitor } from './tokens.js';

const FROM = { email: 'forms@mail.botform.app', name: 'BotForm' };
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const QUARTER = 15 * 60 * 1000;
const KEEP = 'Your answers are still here: copy them and send them to whoever shared this form.';

const LATER = [503, 'later', `The answers couldn’t be emailed right now. ${KEEP}`];
const UNREACHABLE = [502, 'owner', `The form owner’s address isn’t accepting email. ${KEEP}`];

const REASONS = {
  E_RECIPIENT_NOT_ALLOWED: UNREACHABLE,
  E_RECIPIENT_PLAN_RESTRICTED: UNREACHABLE,
  E_RECIPIENT_SUPPRESSED: UNREACHABLE,
  E_DELIVERY_FAILED: UNREACHABLE,
  E_CONTENT_TOO_LARGE: [413, 'size', `That’s more than one email can hold. ${KEEP}`],
};

const cap = (value, fallback) => (Number.isInteger(Number(value)) && value !== '' && Number(value) >= 0 ? Number(value) : fallback);
const meter = (env) => env.METER.getByName('email');

function addressOf(raw) {
  const email = tidyEmail(raw);
  if (typeof raw !== 'string' || !isEmail(email)) throw new Refusal(400, 'address', 'That doesn’t look like a complete email address.');
  return email;
}

async function isPerson(env, token, request) {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const response = await fetch(SITEVERIFY, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: request.headers.get('cf-connecting-ip') ?? undefined }),
  });
  const result = await response.json().catch(() => ({}));
  if (!result.success) return false;
  // Cloudflare's published test secrets always answer for example.com and leave the action out.
  if (/^[123]x0{20,}/.test(env.TURNSTILE_SECRET)) return true;
  return result.hostname === new URL(env.SITE).hostname && result.action === 'verify';
}

/** Step one: emails a 6-digit code. */
export async function sendCode(request, env, now) {
  const day = dayOf(now);
  const from = await visitor(env, ipOf(request), day);
  await slowDown(env.CODE_RATE, from);
  const { email: raw, turnstile } = await readJSON(request, 4000);
  const email = addressOf(raw);
  if (!await isPerson(env, turnstile, request)) throw new Refusal(403, 'person', 'The check that you’re a person didn’t pass. Try again.');

  const who = await ownerSig(env, email);
  const total = cap(env.DAILY_CAP, 300);
  const until = endOfDay(now);
  const full = await meter(env).take([
    { name: 'address', label: `code:${who}:${Math.floor(now / QUARTER)}`, limit: 3, until: now + QUARTER },
    { name: 'address', label: `code:${who}:${day}`, limit: 6, until },
    { name: 'visitor', label: `code:${from}`, limit: 10, until },
    // Codes get a third of the day at most, so asking for codes can't use up everyone's answers.
    { name: 'total', label: `codes:${day}`, limit: Math.ceil(total / 3), until },
    { name: 'total', label: `all:${day}`, limit: total, until },
  ], now);
  if (full === 'total') throw new Refusal(503, 'later', 'We can’t send more codes today. Try again tomorrow, or use a Google Sheet for now.');
  if (full) throw new Refusal(429, 'fast', 'That’s enough codes for now. Use the last one we sent, or try again later.');

  try {
    await env.EMAIL.send({ to: email, from: FROM, ...codeEmail(await code(env, email, now)), headers: { 'Auto-Submitted': 'auto-generated' } });
  } catch (error) {
    console.log('code email failed', error.code ?? error.name);
    const unreachable = REASONS[error.code] === UNREACHABLE || error.code === 'E_VALIDATION_ERROR';
    throw unreachable ? new Refusal(502, 'address', 'That address isn’t accepting email. Check it, or use another one.') : new Refusal(503, 'later', 'We couldn’t send the code just now. Try again in a few minutes.');
  }
  return json({ ok: true });
}

/** Step two: trades the right code for a signature that goes into the form. */
export async function confirmCode(request, env, now) {
  await slowDown(env.CHECK_RATE, await visitor(env, ipOf(request), dayOf(now)));
  const { email: raw, code: given } = await readJSON(request, 1000);
  const email = addressOf(raw);
  const sig = await ownerSig(env, email);
  const full = await meter(env).take([
    { name: 'tries', label: `try:${sig}:${Math.floor(now / QUARTER)}`, limit: 5, until: now + QUARTER },
    { name: 'tries', label: `try:${sig}:${dayOf(now)}`, limit: 20, until: endOfDay(now) },
  ], now);
  if (full) throw new Refusal(429, 'fast', 'Too many tries. Wait 15 minutes, then ask for a new code.');
  if (!await codeMatches(env, email, String(given ?? '').replace(/\D/g, ''), now)) throw new Refusal(403, 'code', 'That code doesn’t match. Check the newest email from us.');
  // Asking for emails again is the way back from "stop all".
  await env.STATE.delete(`stop:${sig}:all`);
  return json({ sig });
}

const LONGEST_LINK = 2000;

/**
 * The same form has the same name whichever kind of link it came by. Made from its content, not its link text:
 * compression can come out differently after a runtime update, and that would undo every "stop".
 */
export const nameOf = async (form) => (await sha256(JSON.stringify(pack(form)))).slice(0, 22);

/** Emails one set of answers to the form's owner. */
export async function sendAnswers(request, env, now) {
  const day = dayOf(now);
  const from = await visitor(env, ipOf(request), day);
  await slowDown(env.SEND_RATE, from);
  const { id, payload, answers: raw, key, trap } = await readJSON(request, 90_000);

  const missing = [404, 'gone', `This form has been deleted, so it can’t send your answers. ${KEEP}`];
  const found = id === undefined
    ? await decode(payload).then((form) => ({ form }), () => null)
    : await findLink(env, String(id));
  if (!found) throw new Refusal(...missing);
  const { form } = found;
  if (form.to.type !== 'email' || !await isConfirmed(env, form.to)) throw new Refusal(403, 'sig', `This form’s email address was never verified. ${KEEP}`);

  const { sig } = form.to;
  const name = await nameOf(form);
  await slowDown(env.FORM_RATE, name);
  const stopped = await Promise.all([env.STATE.get(`stop:${sig}:${name}`), env.STATE.get(`stop:${sig}:all`)]);
  if (stopped.some((value) => value !== null)) throw new Refusal(410, 'stopped', `The owner has stopped emails from this form. ${KEEP}`);

  const answers = readAnswers(form, raw);
  if (!answers || typeof key !== 'string' || !/^[\w-]{8,64}$/.test(key)) throw new Refusal(400, 'answers', `Some of these answers don’t fit the form. ${KEEP}`);
  if (trap) return json({ ok: true });

  const until = endOfDay(now);
  const send = `${name}:${key}`;
  const full = await meter(env).begin(send, [
    { name: 'owner', label: `owner:${sig}:${day}`, limit: cap(env.OWNER_CAP, 100), until },
    { name: 'visitor', label: `send:${from}`, limit: 100, until },
    { name: 'total', label: `all:${day}`, limit: cap(env.DAILY_CAP, 300), until },
  ], now);
  if (full === 'repeat') return json({ ok: true, repeat: true });
  if (full === 'busy') throw new Refusal(409, 'busy', 'That’s still on its way. Give it a minute, then try again.');
  if (full) {
    console.log('cap reached', full);
    throw new Refusal(...LATER);
  }

  const link = id === undefined ? `${env.SITE}/f/#${payload}` : `${env.SITE}/f/${id}`;
  const stop = `${env.SITE}/api/stop?${new URLSearchParams({ f: name, o: sig, t: await stopToken(env, sig, name) })}`;
  const { replyTo, ...email } = answerEmail(form, answers, { link: link.length > LONGEST_LINK ? '' : link, stop });
  const message = {
    to: form.to.value, from: FROM, ...email,
    headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click', 'Auto-Submitted': 'auto-generated' },
  };
  try {
    try {
      await env.EMAIL.send(replyTo ? { ...message, replyTo } : message);
    } catch (error) {
      // Someone's unusual address shouldn't cost the owner the whole answer.
      if (!replyTo || error.code !== 'E_VALIDATION_ERROR') throw error;
      await env.EMAIL.send(message);
    }
  } catch (error) {
    await meter(env).finish(send, false);
    console.log('answer email failed', error.code ?? error.name);
    return no(...(REASONS[error.code] ?? LATER));
  }
  await meter(env).finish(send, true);
  return json({ ok: true });
}
