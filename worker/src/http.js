// Small pieces every route uses.

export const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

/** A refusal. `error` is for the page's code, `say` is for the person reading it. */
export const no = (status, error, say) => json({ error, say }, status);

export class Refusal extends Error {
  constructor(...args) {
    super(args[1]);
    this.response = no(...args);
  }
}

const TOO_BIG = [413, 'size', 'That’s too much to send at once.'];

/** Reads a body, giving up as soon as it grows past `limit` bytes. */
export async function readText(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) throw new Refusal(...TOO_BIG);
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > limit) throw new Refusal(...TOO_BIG);
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** Reads a JSON object of at most `limit` bytes. */
export async function readJSON(request, limit) {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) throw new Refusal(415, 'type', 'That request wasn’t understood.');
  const text = await readText(request, limit);
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* Refused below. */ }
  throw new Refusal(400, 'json', 'That request wasn’t understood.');
}

export const ipOf = (request) => request.headers.get('cf-connecting-ip') ?? 'unknown';

export async function slowDown(limiter, key) {
  const { success } = await limiter.limit({ key });
  if (!success) throw new Refusal(429, 'fast', 'That was a lot at once. Wait a minute, then try again.');
}

export const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
export const endOfDay = (now) => Date.parse(`${dayOf(now)}T00:00:00Z`) + 86_400_000;
