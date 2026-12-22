// ads.txt 1.1 and app-ads.txt 1.0 (IAB Tech Lab): build and lint. No DOM in here.

export const VARIABLES = {
  OWNERDOMAIN: { domain: true },
  MANAGERDOMAIN: { domain: true, country: true, many: true },
  INVENTORYPARTNERDOMAIN: { domain: true, many: true },
  SUBDOMAIN: { domain: true, many: true },
  CONTACT: { many: true },
};
export const NO_SELLERS = 'placeholder.example.com, placeholder, DIRECT, placeholder';

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const DOMAIN = new RegExp(`^(?:${LABEL}\\.)+${LABEL}$`, 'i');
export const isDomain = (s) => s.length <= 253 && DOMAIN.test(s) && !/^[\d.]+$/.test(s);

/** Cut a pasted URL down to its host name. */
export const toDomain = (s) => s.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/[/?#:].*$/, '').toLowerCase();

export function build(state) {
  const out = [];
  for (const r of state.rows) {
    if (!r.domain.trim() && !r.account.trim()) continue;
    const fields = [toDomain(r.domain), r.account.trim(), r.rel, r.cert.trim()];
    if (!fields[3]) fields.pop();
    out.push(fields.join(', '));
  }
  if (!out.length && state.none) out.push(NO_SELLERS);
  const vars = state.vars.filter((v) => v.value.trim() && !(state.kind === 'app-ads.txt' && v.name === 'SUBDOMAIN'));
  if (vars.length && out.length) out.push('');
  for (const v of vars) {
    const value = VARIABLES[v.name]?.domain ? v.value.split(',').map((p, i) => (i ? p.trim().toUpperCase() : toDomain(p))).filter(Boolean).join(', ') : v.value.trim();
    out.push(`${v.name}=${value}`);
  }
  return out.length ? out.join('\n') + '\n' : '';
}

export function parse(text, kind = 'ads.txt') {
  const doc = { direct: 0, reseller: 0, vars: 0, systems: new Set(), issues: [] };
  const add = (level, line, msg) => doc.issues.push({ level, line, msg });
  const seenRows = new Map();
  const countries = new Set();
  let owner = 0;
  let any = false;

  text.replace(/^﻿/, '').split(/\r\n|\r|\n/).forEach((raw, i) => {
    const n = i + 1;
    const body = raw.replace(/#.*$/, '').replace(/;.*$/, '').trim(); // comments, then extension data
    if (!body) return;
    const variable = body.match(/^([A-Za-z][\w-]*)\s*=\s*(.*)$/);
    if (variable) {
      any = true;
      return checkVariable(n, variable[1].toUpperCase(), variable[2].trim());
    }

    const f = body.split(',').map((s) => s.trim());
    if (f.length < 3) return add('error', n, 'A record needs three fields: ad system domain, account ID, DIRECT or RESELLER.');
    any = true;
    if (f.length > 4) add('error', n, 'Too many fields. A record has three, plus an optional certification ID.');
    const [domain, account, rel, cert] = f;
    if (!isDomain(domain)) add('error', n, /:\/\/|\//.test(domain) ? 'Field 1 is a bare domain, not a URL.' : `“${domain}” is not a valid domain.`);
    if (!account) add('error', n, 'Account ID is missing.');
    else if (/\s/.test(account)) add('error', n, 'Account ID contains a space. URL-encode it as %20.');
    if (/^direct$/i.test(rel)) doc.direct++;
    else if (/^reseller$/i.test(rel)) doc.reseller++;
    else add('error', n, `Field 3 must be DIRECT or RESELLER, not “${rel}”.`);
    if (cert && /\s/.test(cert)) add('error', n, 'Certification ID contains a space.');
    doc.systems.add(domain.toLowerCase());
    const key = [domain.toLowerCase(), account, rel.toUpperCase()].join();
    if (seenRows.has(key)) add('warn', n, `Same record as line ${seenRows.get(key)}.`);
    else seenRows.set(key, n);
  });

  function checkVariable(n, name, value) {
    doc.vars++;
    const spec = VARIABLES[name];
    if (!spec) return add('info', n, `${name} is not a variable in the spec, so readers will skip it.`);
    if (!value) return add('error', n, `${name} has no value.`);
    if (name === 'SUBDOMAIN' && kind === 'app-ads.txt') add('warn', n, 'SUBDOMAIN is not used in app-ads.txt and is ignored there.');
    if (!spec.domain) return;
    const [domain, country, ...rest] = value.split(',').map((s) => s.trim());
    if (!isDomain(domain)) add('error', n, `${name} takes a bare domain like example.com.`);
    else if (name !== 'SUBDOMAIN' && /^www\./i.test(domain)) add('error', n, `${name} takes the root domain. Drop the “www.”.`);
    if (name === 'OWNERDOMAIN' && owner++) add('warn', n, 'Only the first OWNERDOMAIN is used.');
    if (spec.country) {
      if (rest.length || (country !== undefined && !/^[a-z]{2}$/i.test(country))) add('error', n, 'After the domain, MANAGERDOMAIN takes one two-letter country code.');
      const key = (country ?? '').toUpperCase();
      if (countries.has(key)) add('error', n, `More than one MANAGERDOMAIN ${key ? `for ${key}` : 'without a country'}. Only one per country is allowed.`);
      countries.add(key);
    } else if (country !== undefined) add('error', n, `${name} takes a single domain.`);
  }

  if (text.trim() && !any && !doc.issues.length) add('error', 0, `No records. To say you sell no ads, use: ${NO_SELLERS}`);
  doc.issues.sort((a, b) => a.line - b.line);
  return doc;
}

export const lint = (text, kind) => parse(text, kind).issues;
