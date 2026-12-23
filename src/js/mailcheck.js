// Asks checkemail.dev whether an address can receive email. It's our own open-source service: no key, nothing stored.
// https://github.com/SaiAkashNeela/checkemail
import { plainEmail } from './schema.js';

/**
 * Why 65: every throwaway, misspelt or mail-less address scores 0, and the best score is 90. In between,
 * you+forms@gmail.com scores 65 and hello@company.com scores 80. People really use both, so a higher bar would
 * turn away good addresses without catching any more bad ones.
 */
export const MIN_SCORE = 65;
const PATIENCE = 2500;

export const THROWAWAY = 'Use a valid email — disposable addresses aren’t allowed.';
export const UNREACHABLE = 'That address can’t receive email — check it.';

/** What's wrong with an address, or '' when it's fine. A reply that makes no sense counts as fine. */
export function verdict(result) {
  if (result?.validations?.is_disposable === true) return THROWAWAY;
  const score = result?.confidence?.score;
  return typeof score === 'number' && score < MIN_SCORE ? UNREACHABLE : '';
}

const known = new Map();

/** Resolves to '' or a message. If the service is slow, busy or down, the address goes through: nobody gets stuck here. */
export async function checkAddress(email, { fetcher = (...args) => fetch(...args), patience = PATIENCE } = {}) {
  const address = plainEmail(email.trim().toLowerCase());
  if (known.has(address)) return known.get(address);
  try {
    const giveUp = new Promise((_, fail) => { setTimeout(fail, patience, new Error('slow')); });
    const ask = async () => {
      const response = await fetcher(`https://checkemail.dev/validate?email=${encodeURIComponent(address)}`, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout?.(patience) });
      return response.ok ? response.json() : null;
    };
    const result = await Promise.race([ask(), giveUp]);
    if (!result) return '';
    const why = verdict(result);
    known.set(address, why);
    return why;
  } catch {
    return '';
  }
}
