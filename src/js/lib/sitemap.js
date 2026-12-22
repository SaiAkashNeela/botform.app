// XML sitemaps (sitemaps.org 0.9): read a URL list, validate, build one file or a split set. No DOM in here.

export const MAX_URLS = 50000;
export const MAX_BYTES = 52428800;
export const MAX_LOC = 2047; // "must be less than 2,048 characters"
export const FREQS = ['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'];

const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const ENTITIES = { '&': '&amp;', "'": '&apos;', '"': '&quot;', '>': '&gt;', '<': '&lt;' };
export const escapeXml = (s) => s.replace(/[&'"<>]/g, (c) => ENTITIES[c]);

const DATE = /^(\d{4})-(\d\d)-(\d\d)(?:T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d))?$/;

/** W3C date or date-time, in the two forms the sitemap schema accepts. */
export function validDate(s) {
  const m = s.match(DATE);
  if (!m) return false;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
}

/** One URL per line, optionally followed by a space, tab or comma and a lastmod date. */
export function read(text) {
  const urls = [];
  const issues = [];
  const add = (level, line, msg) => issues.push({ level, line, msg });
  const seen = new Set();
  let origin = '';

  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (!line) return;
    const m = line.match(/^(.*?)(?:\s*[\t,;]\s*|\s+)(\d{4}(?:-\S*)?)$/);
    const [source, lastmod] = m ? [m[1], m[2]] : [line, ''];

    let url;
    try {
      url = new URL(source);
    } catch {
      return add('error', n, 'Needs a full URL, including https://. Skipped.');
    }
    if (!/^https?:$/.test(url.protocol)) return add('error', n, 'Only http and https URLs belong in a sitemap. Skipped.');
    if (url.username || url.password) return add('error', n, 'URL contains a user name or password. Skipped.');
    if (!origin) origin = url.origin;
    if (url.origin !== origin) return add('error', n, `Not on ${origin}. One sitemap covers one protocol and host. Skipped.`);
    if (url.hash) {
      url.hash = '';
      add('warn', n, 'Removed the # part. It points inside a page, not to one.');
    }
    const loc = url.href.replace(/#$/, '');
    if (loc.length > MAX_LOC) return add('error', n, 'Longer than 2,047 characters. Skipped.');
    if (seen.has(loc)) return add('info', n, 'Duplicate, listed once.');
    seen.add(loc);
    if (lastmod && !validDate(lastmod)) {
      add('error', n, 'lastmod must look like 2026-03-31 or 2026-03-31T09:30:00Z. Left out.');
      urls.push({ loc, lastmod: '' });
    } else urls.push({ loc, lastmod });
  });
  return { urls, origin, issues };
}

const entry = (u, { lastmod, freq, priority }) => {
  const date = u.lastmod || lastmod;
  return `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n${date ? `    <lastmod>${date}</lastmod>\n` : ''}${freq ? `    <changefreq>${freq}</changefreq>\n` : ''}${priority ? `    <priority>${priority}</priority>\n` : ''}  </url>\n`;
};

const byteLength = (s) => new TextEncoder().encode(s).length;

/** Returns [{name, text, urls}]. More than one file means the first is an index of the others. */
export function build({ urls, origin }, options = {}, limits = {}) {
  if (!urls.length) return [];
  const maxUrls = limits.urls ?? MAX_URLS;
  const maxBytes = limits.bytes ?? MAX_BYTES;
  const open = `${HEAD}<urlset xmlns="${NS}">\n`;
  const close = '</urlset>\n';
  const frame = byteLength(open + close);

  const chunks = [];
  let chunk = null;
  for (const u of urls) {
    const xml = entry(u, options);
    const bytes = byteLength(xml);
    if (!chunk || chunk.count >= maxUrls || chunk.bytes + bytes > maxBytes) chunks.push(chunk = { parts: [], count: 0, bytes: frame });
    chunk.parts.push(xml);
    chunk.count++;
    chunk.bytes += bytes;
  }
  const files = chunks.map((c, i) => ({ name: chunks.length > 1 ? `sitemap-${i + 1}.xml` : 'sitemap.xml', text: open + c.parts.join('') + close, urls: c.count }));
  if (files.length === 1) return files;
  const index = `${HEAD}<sitemapindex xmlns="${NS}">\n${files.map((f) => `  <sitemap>\n    <loc>${escapeXml(`${origin}/${f.name}`)}</loc>\n  </sitemap>\n`).join('')}</sitemapindex>\n`;
  return [{ name: 'sitemap.xml', text: index, urls: 0, index: true }, ...files];
}
