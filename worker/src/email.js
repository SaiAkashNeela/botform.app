// Confirming an owner's address, and emailing them what people answered. Nothing said in a form is stored or logged.
import { isEmail } from '../../src/js/schema.js';
import { answerEmail, codeEmail, MAX_ANSWERS } from './answers.js';
import { dayOf, endOfDay, ipOf, json, no, readJSON, Refusal, slowDown } from './http.js';
import { isConfirmed } from './links.js';
import { KEEP, nameOf, once, readSend } from './sends.js';
import { code, codeMatches, ownerId, ownerSig, stopToken, tidyEmail, visitor } from './tokens.js';

const FROM = { email: 'forms@mail.botform.app', name: 'BotForm' };
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const QUARTER = 15 * 60 * 1000;

// Anything Cloudflare refuses for a reason of its own, its daily limit included.
const LATER = [503, 'later', `The answers couldn’t be emailed right now. ${KEEP}`];
const UNREACHABLE = [502, 'owner', `The form owner’s address isn’t accepting email. ${KEEP}`];

const REASONS = {
  E_RECIPIENT_NOT_ALLOWED: UNREACHABLE,
  E_RECIPIENT_PLAN_RESTRICTED: UNREACHABLE,
  E_RECIPIENT_SUPPRESSED: UNREACHABLE,
  E_DELIVERY_FAILED: UNREACHABLE,
  RECIPIENT_REJECTED: UNREACHABLE,
  E_CONTENT_TOO_LARGE: [413, 'size', `That’s more than one email can hold. ${KEEP}`],
};

/**
 * What the SENDWIRE binding offers. It answers with a refusal instead of throwing one.
 * @typedef {{ ok: true, messageId: string } | { ok: false, error: { code: string, message: string, retryable: boolean } }} SendResult
 * @typedef {{ send(message: object): Promise<SendResult> }} Sendwire
 */

// A message that isn't right in itself: Cloudflare's code for it, and sendwire's.
const isMalformed = ({ code }) => code === 'E_VALIDATION_ERROR' || code === 'INVALID_MESSAGE';

/**
 * Sends one email, or throws an error with the refusal's code. Cloudflare's "too fast" passes within seconds, so only that
 * one is tried again. Sendwire's own RATE_LIMITED lasts up to a minute, too long to keep someone waiting.
 * @param {{ SENDWIRE: Sendwire }} env
 */
async function mail(env, message) {
  for (let tries = 0; ; tries += 1) {
    const result = await env.SENDWIRE.send(message);
    if (result.ok) return;
    const { code: why } = result.error;
    if (why !== 'E_RATE_LIMIT_EXCEEDED' || tries === 2) throw Object.assign(new Error('The email was refused'), { code: why });
    await new Promise((done) => { setTimeout(done, (tries + 1) * 600 * (1 + Math.random())); });
  }
}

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
export async function sendCode(request, env, now, { checkMailbox }) {
  const day = dayOf(now);
  const from = await visitor(env, ipOf(request), day);
  await slowDown(env.CODE_RATE, from);
  const { email: raw, turnstile } = await readJSON(request, 4000);
  const email = addressOf(raw);
  if (!await isPerson(env, turnstile, request)) throw new Refusal(403, 'person', 'The check that you’re a person didn’t pass. Try again.');

  const why = await checkMailbox(email);
  if (why) throw new Refusal(400, 'address', why);
  // The burst limit resets every minute. This one keeps a patient visitor from mailing codes to strangers all day.
  const room = await env.METER.getByName(`visitor:${from}`).take([{ label: `code:${from}`, limit: 10, until: endOfDay(now) }], now);
  if (!room) throw new Refusal(429, 'fast', 'That’s enough codes for today. Use the last one we sent, or try again tomorrow.');
  // And this one protects the inbox: many visitors together can't fill it. Stopped addresses count too, as a code is their way back.
  const welcome = await env.METER.getByName(`tries:${await ownerSig(env, email)}`).take([
    { label: `code:${day}`, limit: 5, until: endOfDay(now) },
    // Codes can be worked out for any address, so one only counts while somebody has asked for it.
    { label: 'asked', limit: Infinity, until: now + 2 * QUARTER },
  ], now);
  if (!welcome) throw new Refusal(429, 'fast', 'That address has had enough codes for today. Use the last one we sent, or try again tomorrow.');

  try {
    await mail(env, { to: email, from: FROM, ...codeEmail(await code(env, email, now)), headers: { 'Auto-Submitted': 'auto-generated' } });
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
  const meter = env.METER.getByName(`tries:${sig}`);
  const room = await meter.take([
    { label: `try:${Math.floor(now / QUARTER)}`, limit: 5, until: now + QUARTER },
    { label: `try:${dayOf(now)}`, limit: 20, until: endOfDay(now) },
  ], now);
  if (!room) throw new Refusal(429, 'fast', 'Too many tries. Wait 15 minutes, then ask for a new code.');
  const right = await codeMatches(env, email, String(given ?? '').replace(/\D/g, ''), now);
  if (!right || !await meter.has('asked', now)) throw new Refusal(403, 'code', 'That code doesn’t match. Check the newest email from us.');
  // Asking for emails again is the way back from "stop all".
  await env.STATE.delete(`stop:${await ownerId(sig)}:all`);
  return json({ sig });
}

const LONGEST_LINK = 2000;

/** Emails one set of answers to the form's owner. There's no limit of ours on how many. */
export async function sendAnswers(request, env, now) {
  const { form, answers, id, payload, key, trap } = await readSend(request, env, MAX_ANSWERS);
  if (form.to.type !== 'email' || !await isConfirmed(env, form.to)) throw new Refusal(403, 'sig', `This form’s email address was never verified. ${KEEP}`);
  const who = await ownerId(form.to.sig);
  const name = await nameOf(form);
  const stopped = await Promise.all([env.STATE.get(`stop:${who}:${name}`), env.STATE.get(`stop:${who}:all`)]);
  if (stopped.some((value) => value !== null)) throw new Refusal(410, 'stopped', `The owner has stopped emails from this form. ${KEEP}`);
  if (trap) return json({ ok: true });

  const link = id === undefined ? `${env.SITE}/f/#${payload}` : `${env.SITE}/f/${id}`;
  const stop = `${env.SITE}/api/stop?${new URLSearchParams({ f: name, o: who, t: await stopToken(env, who, name) })}`;
  const write = (canReply) => ({
    to: form.to.value, from: FROM, ...answerEmail(form, answers, { link: link.length > LONGEST_LINK ? '' : link, stop, canReply }),
    headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click', 'Auto-Submitted': 'auto-generated' },
  });
  const message = write(true);
  return once(env, form, key, now, async () => {
    try {
      await mail(env, message).catch((error) => {
        // Someone's unusual address shouldn't cost the owner the whole answer.
        if (!message.replyTo || !isMalformed(error)) throw error;
        return mail(env, write(false));
      });
      return json({ ok: true });
    } catch (error) {
      console.log('answer email failed', error.code ?? error.name);
      return no(...(REASONS[error.code] ?? LATER));
    }
  });
}
