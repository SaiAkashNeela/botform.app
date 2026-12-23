// The part of mailbox.js that plain Node can load too, so the tests can.
import { UNREACHABLE, verdict } from '../../src/js/mailcheck.js';

/** Returns a function that resolves to '' or what's wrong with an address. */
export function mailboxChecker({ createValidator, dohResolver, parseList, withCache }, lists, resolver = dohResolver) {
  const dns = withCache(resolver);
  const validate = createValidator({ resolver: dns, lists: Object.fromEntries(Object.entries(lists).map(([name, text]) => [name, parseList(text)])) });
  return async (email) => {
    const why = verdict(await validate(email));
    if (why !== UNREACHABLE) return why;
    // The library scores an address 0 when DNS doesn't answer at all. That says nothing about the address, so ask once
    // more: a real answer comes from the cache, and a failed lookup fails again.
    return dns.resolveMx(email.split('@').pop()).then(() => why, () => '');
  };
}
