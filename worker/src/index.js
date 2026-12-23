// The entry point Cloudflare runs. Kept apart from app.js so the tests can load the rest in plain Node.
import { DurableObject } from 'cloudflare:workers';
import { handle } from './app.js';
import { checkMailbox } from './mailbox.js';
import { Tally } from './tally.js';

/** Exact counts, in one place. See tally.js. */
export class Meter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.tally = new Tally(ctx.storage);
  }

  take(rows, now) { return this.tally.take(rows, now); }

  has(label, now) { return this.tally.has(label, now); }

  begin(id, now) { return this.tally.begin(id, now); }

  finish(id, sent) { return this.tally.finish(id, sent); }

  alarm() { return this.tally.sweep(Date.now()); }
}

export default { fetch: (request, env) => handle(request, env, { checkMailbox }) };
