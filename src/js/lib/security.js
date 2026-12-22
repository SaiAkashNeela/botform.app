// security.txt (RFC 9116 + the IANA field registry): build and lint. No DOM in here.

export const FIELDS = {
  contact: { name: 'Contact', uri: true, required: true },
  expires: { name: 'Expires', once: true, required: true },
  encryption: { name: 'Encryption', uri: true },
  acknowledgments: { name: 'Acknowledgments', uri: true },
  'preferred-languages': { name: 'Preferred-Languages', once: true },
  canonical: { name: 'Canonical', uri: true },
  policy: { name: 'Policy', uri: true },
  hiring: { name: 'Hiring', uri: true },
  csaf: { name: 'CSAF', uri: true },
  'bug-bounty': { name: 'Bug-Bounty', once: true },
};

const DATE_TIME = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(\.\d+)?(Z|[+-]\d\d:\d\d)$/i;

/** RFC 3339 date-time to epoch ms, or NaN. Rejects days that do not exist. */
export function parseDateTime(value) {
  const m = value.match(DATE_TIME);
  if (!m) return NaN;
  const [, y, mo, d] = m.map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return NaN;
  return Date.parse(value.toUpperCase());
}

/** Bare e-mail addresses and phone numbers get the scheme the RFC asks for. */
export function contactUri(value) {
  const v = value.trim();
  if (/^[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/.test(v)) return `mailto:${v}`;
  if (/^\+[\d\s().-]{6,}$/.test(v)) return `tel:${v.replace(/[\s().]/g, '')}`;
  return v;
}

export function build(state) {
  const out = [];
  const each = (key, name, map = (v) => v.trim()) => state[key].map(map).filter(Boolean).forEach((v) => out.push(`${name}: ${v}`));
  each('contact', 'Contact', contactUri);
  if (state.expires) out.push(`Expires: ${state.expires}T23:59:59Z`);
  each('encryption', 'Encryption');
  each('acknowledgments', 'Acknowledgments');
  const langs = state.languages.split(',').map((s) => s.trim()).filter(Boolean);
  if (langs.length) out.push(`Preferred-Languages: ${langs.join(', ')}`);
  each('canonical', 'Canonical');
  each('policy', 'Policy');
  each('hiring', 'Hiring');
  each('csaf', 'CSAF');
  if (['True', 'False'].includes(state.bounty)) out.push(`Bug-Bounty: ${state.bounty}`);
  return out.length ? out.join('\n') + '\n' : '';
}

const validLanguage = (tag) => {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
};

export function parse(text, now = Date.now()) {
  const doc = { fields: {}, signed: false, expires: NaN, issues: [] };
  const add = (level, line, msg) => doc.issues.push({ level, line, msg });
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n/);
  let armor = ''; // OpenPGP cleartext wrapper: skip its header and signature

  lines.forEach((raw, i) => {
    const n = i + 1;
    if (/^-----BEGIN PGP SIGNED MESSAGE-----/.test(raw)) { doc.signed = true; armor = 'head'; return; }
    if (/^-----BEGIN PGP SIGNATURE-----/.test(raw)) { armor = 'sig'; return; }
    if (armor === 'sig') return;
    if (armor === 'head') { if (!raw.trim()) armor = ''; return; }
    if (!raw.trim() || raw.startsWith('#')) return;

    const m = raw.match(/^([^\s:]+):(.*)$/);
    if (!m) return add('error', n, 'Not a field. Each line is “Name: value”; comments start with #.');
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    const field = FIELDS[key];
    if (!m[2].startsWith(' ')) add('error', n, 'Put one space after the colon.');
    if (!value) return add('error', n, `${field?.name ?? m[1]} has no value.`);
    (doc.fields[key] ??= []).push({ n, value });
    if (!field) return add('info', n, `“${m[1]}” is not a registered field. Readers must ignore it.`);
    if (field.once && doc.fields[key].length > 1) add('error', n, `${field.name} may appear only once.`);

    if (field.uri) {
      if (/^http:/i.test(value)) add('error', n, 'Web links must start with https://.');
      else if (!/^[a-z][a-z0-9+.-]*:\S+$/i.test(value)) {
        add('error', n, key === 'contact' ? 'Contact must be a URI: mailto:, tel: or https://.' : `${field.name} must be a full URI, usually https://.`);
      }
      if (key === 'csaf' && !/\/provider-metadata\.json$/.test(value)) add('warn', n, 'CSAF should point to a provider-metadata.json file.');
    }
    if (key === 'expires') {
      doc.expires = parseDateTime(value);
      if (Number.isNaN(doc.expires)) add('error', n, 'Expires must be an RFC 3339 date and time, like 2027-06-30T23:59:59Z.');
      else if (doc.expires <= now) add('error', n, 'This date has passed, so the file counts as stale.');
      else if (doc.expires - now > 366 * 864e5) add('warn', n, 'More than a year away. RFC 9116 recommends less than a year.');
    }
    if (key === 'preferred-languages') {
      const bad = value.split(',').map((s) => s.trim()).filter((s) => !validLanguage(s));
      if (bad.length) add('error', n, `Not a language tag: ${bad.map((b) => b || '(empty)').join(', ')}. Use tags like en, pt-BR.`);
    }
    if (key === 'bug-bounty' && !/^(true|false)$/i.test(value)) add('error', n, 'Bug-Bounty is either True or False.');
  });

  for (const key of ['contact', 'expires']) {
    if (!doc.fields[key]) add('error', 0, `${FIELDS[key].name} is required.`);
  }
  if ((doc.fields.csaf?.length ?? 0) > 1) add('warn', doc.fields.csaf[1].n, 'CSAF allows more than one entry but advises against it.');
  if (doc.signed && !doc.fields.canonical) add('warn', 0, 'Signed files should include Canonical, so the signature covers the location.');
  if (text && !/\n$/.test(text)) add('info', lines.length, 'Every line has to end with a line break, including the last one.');
  doc.issues.sort((a, b) => a.line - b.line);
  return doc;
}

export const lint = (text, now) => parse(text, now).issues;
