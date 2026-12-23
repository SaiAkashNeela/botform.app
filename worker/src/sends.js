// What sending by email and by webhook share: reading a set of answers, and never sending the same one twice.
import { decode, pack } from '../../src/js/codec.js';
import { readAnswers } from './answers.js';
import { json, readJSON, Refusal } from './http.js';
import { findLink } from './links.js';
import { sha256 } from './tokens.js';

export const KEEP = 'Your answers are still here: copy them and send them to whoever shared this form.';

/**
 * The same form has the same name whichever kind of link it came by. Made from its content, not its link text:
 * compression can come out differently after a runtime update, and that would undo every "stop".
 */
export const nameOf = async (form) => (await sha256(JSON.stringify(pack(form)))).slice(0, 22);

/** Reads { id | payload, answers, key, trap } and checks the answers against the form itself. */
export async function readSend(request, env, max) {
  const { id, payload, answers: raw, key, trap } = await readJSON(request, max + 70_000);
  const found = id === undefined ? await decode(payload).then((form) => ({ form }), () => null) : await findLink(env, String(id));
  if (!found) throw new Refusal(404, 'gone', `This form has been deleted, so it can’t send your answers. ${KEEP}`);
  const answers = readAnswers(found.form, raw, max);
  if (!answers || typeof key !== 'string' || !/^[\w-]{8,64}$/.test(key)) throw new Refusal(400, 'answers', `Some of these answers don’t fit the form. ${KEEP}`);
  return { form: found.form, id, payload, answers, key, trap };
}

/** Runs `work` unless this exact answer already went out. Each form has its own memory, so a busy one can't slow the rest. */
export async function once(env, form, key, now, work) {
  const meter = env.METER.getByName(`form:${await nameOf(form)}`);
  const state = await meter.begin(key, now);
  if (state === 'repeat') return json({ ok: true, repeat: true });
  if (state === 'busy') throw new Refusal(409, 'busy', 'That’s still on its way. Give it a minute, then try again.');
  let sent = false;
  try {
    const response = await work();
    sent = response.ok;
    return response;
  } finally {
    await meter.finish(key, sent);
  }
}
