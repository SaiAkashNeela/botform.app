// Delivers finished answers to the place the form owner chose. Google Sheets and the webhooks that allow it are reached
// straight from this browser. Email and other webhooks go through the small Worker in worker/.
import { collect, formId, summary } from './engine.js';
import { hookRoute } from './schema.js';

const TIMEOUT = 25000;

/**
 * What a webhook receives. People build automations on these names, so they can gain fields but never lose or rename one.
 * `answers` has the questions that were asked; a skipped one is ''. `questions` always has all of them.
 */
export function hookBody(form, answers, { id, link, now = new Date() }) {
  return {
    id,
    form: { title: form.title, ...(link ? { id: link } : {}) },
    submitted_at: now.toISOString(),
    answers: collect(form, answers),
    questions: form.qs.filter((q) => q.type !== 'say').map(({ key, text, type }) => ({ key, text, type })),
  };
}

/** The body the first Sheet scripts were written for. `columns` lets the first row come out in question order. */
export function payload(form, answers, { id, trap = '', now = new Date() } = {}) {
  return {
    formId: formId(form),
    id,
    submittedAt: now.toISOString(),
    columns: form.qs.filter((q) => q.type !== 'say').map((q) => q.key),
    answers: collect(form, answers),
    ...(trap ? { trap } : {}),
  };
}

export function answersText(form, answers) {
  const lines = summary(form, answers).map(({ key, text }) => `${key}: ${text}`);
  return `${form.title ? `${form.title}\n\n` : ''}${lines.join('\n')}`;
}

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Discord allows 25 fields, 1,024 characters each and 6,000 in all, so long answers are shortened there. */
export function discordBody(form, answers, now = new Date()) {
  const rows = summary(form, answers);
  const shown = rows.slice(0, rows.length > 25 ? 24 : 25);
  const title = cut(form.title || 'New answer', 256);
  let room = 5600 - title.length;
  const fields = shown.map(({ key, text }, i) => {
    const share = Math.floor(room / (shown.length - i));
    const name = cut(key, 256);
    const value = cut(text, Math.max(20, Math.min(1024, share - name.length)));
    room -= name.length + value.length;
    return { name, value, inline: value.length < 40 };
  });
  if (rows.length > shown.length) fields.push({ name: 'And more', value: `${rows.length - shown.length} more answers did not fit here.` });
  return { embeds: [{ title, fields, timestamp: now.toISOString() }], allowed_mentions: { parse: [] } };
}

/** For forms from before addresses were verified: the person's own email app. RFC 6068, so percent-encoded with CRLF line breaks. */
export function mailtoHref(form, answers) {
  const body = summary(form, answers).map(({ key, text }) => `${key}: ${text}`).join('\n').replace(/\r?\n/g, '\r\n');
  return `mailto:${encodeURIComponent(form.to.value).replace(/%40/g, '@')}?subject=${encodeURIComponent(form.title || 'My answers')}&body=${encodeURIComponent(body)}`;
}

const offline = () => globalThis.navigator?.onLine === false;

async function toSheet(form, answers, options, fetcher) {
  const old = payload(form, answers, options);
  // Scripts pasted before webhooks existed read the old names, so a Sheet gets both.
  const body = form.to.type === 'sheet' ? old : { ...hookBody(form, answers, { ...options, link: options.source?.id }), ...old };
  let response;
  try {
    // text/plain keeps this a simple request: Apps Script can't answer the preflight that JSON would trigger.
    response = await fetcher(form.to.value, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      credentials: 'omit',
      signal: AbortSignal.timeout?.(TIMEOUT),
    });
  } catch {
    // No receipt isn't proof of failure. Trying again is safe because the script recognises the id.
    return offline()
      ? { status: 'failed', note: 'You seem to be offline. Your answers are still here.' }
      : { status: 'failed', unsure: true, note: 'I didn’t get a receipt, so I can’t be sure that arrived. Trying again won’t create a duplicate.' };
  }
  const result = await response.json().catch(() => null);
  if (result?.ok) return { status: 'sent', repeat: Boolean(result.repeat) };
  return { status: 'failed', note: 'The form owner’s Sheet didn’t accept that. Try again, or copy your answers and send them yourself.', detail: result?.error };
}

async function toDiscord(form, answers, options, fetcher) {
  if (options.trap) return { status: 'sent' };
  let response;
  try {
    response = await fetcher(`${form.to.value}?wait=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(discordBody(form, answers)),
      credentials: 'omit',
      signal: AbortSignal.timeout?.(TIMEOUT),
    });
  } catch {
    return { status: 'failed', note: offline() ? 'You seem to be offline. Your answers are still here.' : 'I couldn’t reach Discord. Your answers are still here.' };
  }
  if (response.ok) return { status: 'sent' };
  if (response.status === 429) return { status: 'failed', note: 'That channel is busy right now. Give it a minute, then try again.' };
  if (response.status === 404) return { status: 'failed', gone: true, final: true, note: 'That channel no longer takes answers. Copy yours and send them to whoever shared this form.' };
  return { status: 'failed', note: 'Discord didn’t accept that. Your answers are still here.' };
}

async function toHook(form, answers, { id, source, trap }, fetcher) {
  if (trap) return { status: 'sent' };
  let response;
  try {
    // text/plain for the same reason as above: no preflight. The body is JSON all the same.
    response = await fetcher(form.to.value, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(hookBody(form, answers, { id, link: source?.id })),
      credentials: 'omit',
      signal: AbortSignal.timeout?.(TIMEOUT),
    });
  } catch {
    return offline()
      ? { status: 'failed', note: 'You seem to be offline. Your answers are still here.' }
      : { status: 'failed', unsure: true, note: 'I didn’t get a receipt, so I can’t be sure that arrived. If you try again, it could arrive twice.' };
  }
  if (response.ok) return { status: 'sent' };
  if (response.status === 429) return { status: 'failed', note: 'The form owner’s app is busy. Give it a minute, then try again.' };
  const gone = response.status === 404 || response.status === 410;
  return { status: 'failed', final: gone, note: gone ? 'The form owner’s app isn’t taking answers any more. Copy yours and send them to whoever shared this form.' : 'The form owner’s app didn’t accept that. Your answers are still here.', detail: `${response.status}` };
}

// Trying again won't help with these, so copying the answers comes first.
const FINAL = ['later', 'owner', 'gone', 'sig', 'stopped', 'size'];

/** Through our Worker: /api/send for email, /api/hook for webhooks. */
async function throughUs(path, answers, { source, id: key, trap }, fetcher) {
  let response;
  try {
    response = await fetcher(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...source, answers, key, ...(trap ? { trap } : {}) }),
      signal: AbortSignal.timeout?.(TIMEOUT),
    });
  } catch {
    return offline()
      ? { status: 'failed', note: 'You seem to be offline. Your answers are still here.' }
      : { status: 'failed', unsure: true, note: 'I didn’t get a receipt, so I can’t be sure that arrived. Trying again won’t send it twice.' };
  }
  const result = await response.json().catch(() => null);
  if (response.ok && result?.ok) return { status: 'sent', repeat: Boolean(result.repeat) };
  return { status: 'failed', code: result?.error, final: FINAL.includes(result?.error), ...(result?.error === 'unsure' ? { unsure: true } : {}), note: result?.say ?? 'That didn’t go through. Your answers are still here.' };
}

/** Resolves to { status: 'sent' | 'handoff' | 'failed', note? }. Never throws. */
export async function send(form, answers, options = {}, fetcher = (...args) => fetch(...args)) {
  if (form.to.type === 'sheet') return toSheet(form, answers, options, fetcher);
  if (form.to.type === 'discord') return toDiscord(form, answers, options, fetcher);
  if (form.to.type === 'webhook') {
    const route = hookRoute(form.to.value);
    if (route === 'relay') return throughUs('/api/hook', answers, options, fetcher);
    return (route === 'sheet' ? toSheet : toHook)(form, answers, options, fetcher);
  }
  if (form.to.type === 'email' && form.to.sig) return throughUs('/api/send', answers, options, fetcher);
  if (form.to.type === 'email') {
    (options.open ?? ((href) => { location.href = href; }))(mailtoHref(form, answers));
    return { status: 'handoff', note: 'No email app? Copy your answers instead.' };
  }
  return { status: 'failed', note: 'This form has nowhere to send answers yet.' };
}
