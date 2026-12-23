// Short links: a form's own link text, kept under a 7-character id until its maker deletes it.
import { decode, encode } from '../../src/js/codec.js';
import { problems } from '../../src/js/schema.js';
import { dayOf, endOfDay, ipOf, json, no, readJSON, Refusal, slowDown } from './http.js';
import { ownerSig, randomId, randomKey, same, sha256, visitor } from './tokens.js';

export const ID = /^[A-Za-z0-9]{7}$/;
const MAX_PAYLOAD = 16 * 1024;

/** Whether an email form carries proof that its address was confirmed. */
export const isConfirmed = async (env, to) => same(to.sig ?? '', await ownerSig(env, to.value));

export async function createLink(request, env, now) {
  const from = await visitor(env, ipOf(request), dayOf(now));
  await slowDown(env.LINK_RATE, from);
  const { payload } = await readJSON(request, MAX_PAYLOAD + 100);
  if (typeof payload !== 'string') throw new Refusal(400, 'form', 'There’s no form in that request.');
  if (payload.length > MAX_PAYLOAD) throw new Refusal(413, 'size', 'This form is too long for a short link. Use the long link instead.');
  const form = await decode(payload).catch((error) => { throw new Refusal(400, 'form', error.message); });
  if (problems(form).some((p) => p.level === 'stop')) throw new Refusal(400, 'form', 'This form isn’t finished yet.');
  if (form.to.type === 'email' && !await isConfirmed(env, form.to)) throw new Refusal(403, 'email', 'Verify your email address again, then get the link.');

  // Links are kept until someone deletes them, so a patient script mustn't be able to fill the store.
  const room = await env.METER.getByName(`visitor:${from}`).take([{ label: `link:${from}`, limit: 200, until: endOfDay(now) }], now);
  if (!room) throw new Refusal(429, 'fast', 'That’s enough short links for today. The long link still works.');

  // Written out again from what was read, so only a form can be stored, never whatever else came along.
  const clean = await encode(form);
  let id = '';
  for (let tries = 0; !id && tries < 5; tries += 1) {
    const candidate = randomId();
    // Asked with list, because KV remembers a "not there" from get for a minute, and the new link would be a 404 meanwhile.
    const { keys } = await env.LINKS.list({ prefix: candidate, limit: 1 });
    if (!keys.length) id = candidate;
  }
  if (!id) throw new Error('No free id');
  const deleteKey = randomKey();
  await env.LINKS.put(id, clean, { metadata: { key: await sha256(deleteKey), made: new Date(now).toISOString().slice(0, 10) } });
  return json({ id, deleteKey }, 201);
}

export async function deleteLink(request, env, now, id) {
  await slowDown(env.LINK_RATE, await visitor(env, ipOf(request), dayOf(now)));
  const { deleteKey } = await readJSON(request, 1000);
  const { value, metadata } = await env.LINKS.getWithMetadata(id);
  if (value === null) return json({ ok: true, gone: true });
  if (typeof deleteKey !== 'string' || !same(await sha256(deleteKey), metadata?.key)) return no(403, 'key', 'Only the browser that made this link can delete it.');
  await env.LINKS.delete(id);
  return json({ ok: true });
}

/** { form, payload } for a stored link, or null. */
export async function findLink(env, id) {
  const payload = ID.test(id) ? await env.LINKS.get(id) : null;
  return payload === null ? null : { payload, form: await decode(payload) };
}
