// Stands in for sendwire under `wrangler dev`: same call, same answers, no address check. Wrangler writes each email to a file.
import { WorkerEntrypoint } from 'cloudflare:workers';

export class Sendwire extends WorkerEntrypoint {
  async send(message) {
    try {
      return { ok: true, messageId: (await this.env.EMAIL.send(message)).messageId };
    } catch (error) {
      return { ok: false, error: { code: error.code ?? 'SEND_FAILED', message: error.message, retryable: false } };
    }
  }
}

export default { fetch: () => new Response(null, { status: 404 }) };
