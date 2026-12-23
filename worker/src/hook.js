// Passes one set of answers on to a webhook that a browser can't post to itself. Nothing here is stored or logged.
import { hookUrl } from '../../src/js/schema.js';
import { hookBody } from '../../src/js/send.js';
import { json, no, Refusal } from './http.js';
import { KEEP, once, readSend } from './sends.js';

const PATIENCE = 5000;
const MAX_BODY = 64 * 1024;
const MAX_HOPS = 3;

/** Posts the body and returns the status. Follows redirects as a browser would, but only to addresses a form could name itself. */
async function post(to, body) {
  const signal = AbortSignal.timeout(PATIENCE);
  const agent = { 'user-agent': 'BotForm (+https://botform.app)' };
  let url = to;
  let init = { method: 'POST', headers: { ...agent, 'content-type': 'application/json' }, body };
  for (let hop = 0; url && hop <= MAX_HOPS; hop += 1) {
    const response = await fetch(url, { ...init, redirect: 'manual', signal });
    // The status is all we need. Letting go of the rest frees the connection.
    response.body?.cancel().catch(() => {});
    if (![301, 302, 303, 307, 308].includes(response.status)) return response.status;
    if (response.status < 307) init = { method: 'GET', headers: agent };
    url = hookUrl(new URL(response.headers.get('location') ?? '', url).href);
  }
  return 0;
}

export async function sendHook(request, env, now) {
  const { form, answers, id, key, trap } = await readSend(request, env, MAX_BODY);
  if (form.to.type !== 'webhook') throw new Refusal(400, 'form', `This form doesn’t use a webhook. ${KEEP}`);
  if (trap) return json({ ok: true });
  const body = JSON.stringify(hookBody(form, answers, { id: key, link: id, now: new Date(now) }));
  if (new TextEncoder().encode(body).length > MAX_BODY) throw new Refusal(413, 'size', `That’s more than a webhook can take. ${KEEP}`);

  return once(env, form, key, now, async () => {
    let status;
    try {
      status = await post(form.to.value, body);
    } catch (error) {
      console.log('webhook failed', error.name);
      return error.name === 'TimeoutError'
        // It may have arrived. Calling it sent would be a guess, so the person decides.
        ? no(504, 'unsure', 'The form owner’s app didn’t confirm that in time, so it may have arrived. If you try again, it could arrive twice.')
        : no(502, 'hook', `I couldn’t reach the form owner’s app. ${KEEP}`);
    }
    if (status >= 200 && status < 300) return json({ ok: true });
    console.log('webhook refused', status);
    if (status === 404 || status === 410) return no(502, 'gone', `The form owner’s app isn’t taking answers any more. ${KEEP}`);
    if (status === 429) return no(503, 'busy', 'The form owner’s app is busy. Give it a minute, then try again.');
    return no(502, 'hook', `The form owner’s app didn’t accept that. ${KEEP}`);
  });
}
