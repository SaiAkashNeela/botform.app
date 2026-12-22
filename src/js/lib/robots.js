// robots.txt: parse, match (RFC 9309), lint and build. No DOM in here.

const AGENT_CHARS = /^[A-Za-z0-9_-]+/; // RFC 9309 allows only letters, "_" and "-"; digits are tolerated because real tokens use them.
const MAX_BYTES = 500 * 1024;
const UTF8 = new TextEncoder();

export const byteLength = (text) => UTF8.encode(text).length;

/** Lower-cased product token of a User-agent value, "*" for the wildcard, "" when unusable. */
export function productToken(value) {
  const v = value.trim();
  if (v === '*' || /^\*\s/.test(v)) return '*';
  return (v.match(AGENT_CHARS) || [''])[0].toLowerCase();
}

/** Split a file into typed lines and groups. Line numbers are 1-based. */
export function parse(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).map((raw, i) => {
    const body = raw.replace(/#.*$/, '').trim();
    if (!body) return { n: i + 1, raw, type: raw.trim() ? 'comment' : 'blank' };
    const colon = body.indexOf(':');
    if (colon < 1) return { n: i + 1, raw, type: 'invalid' };
    const key = body.slice(0, colon).trim().toLowerCase();
    const value = body.slice(colon + 1).trim();
    const known = ['user-agent', 'allow', 'disallow', 'sitemap'];
    return { n: i + 1, raw, type: known.includes(key) ? key : 'other', key, value };
  });

  const groups = [];
  const sitemaps = [];
  let group = null;
  let open = false; // still collecting user-agent lines for the current group
  for (const line of lines) {
    if (line.type === 'user-agent') {
      if (!open) groups.push(group = { agents: [], rules: [], others: [] });
      open = true;
      group.agents.push({ n: line.n, value: line.value, token: productToken(line.value) });
    } else if (line.type === 'allow' || line.type === 'disallow') {
      if (group) group.rules.push({ n: line.n, type: line.type, path: line.value });
      else line.orphan = true;
      open = false;
    } else if (line.type === 'sitemap') {
      sitemaps.push({ n: line.n, url: line.value });
    } else if (line.type === 'other' && group) {
      group.others.push(line); // other records never end a run of user-agent lines
      line.midGroup = open;
    }
  }
  return { lines, groups, sitemaps };
}

const hex = (byte) => '%' + byte.toString(16).toUpperCase().padStart(2, '0');
const encodeChar = (ch) => Array.from(UTF8.encode(ch), hex).join('');
const UNRESERVED = /[A-Za-z0-9\-._~]/;

/**
 * Bring a rule path or a URL path to one comparable form (RFC 9309, 2.2.2):
 * non-ASCII is percent-encoded, encoded unreserved ASCII is decoded,
 * and ":", "/" and friends inside a query string are encoded.
 */
export function normalisePath(path) {
  let out = '';
  let inQuery = false;
  for (let i = 0; i < path.length; i++) {
    const ch = path[i];
    if (ch === '%' && /^[0-9a-f]{2}$/i.test(path.slice(i + 1, i + 3))) {
      const code = parseInt(path.slice(i + 1, i + 3), 16);
      const plain = String.fromCharCode(code);
      out += UNRESERVED.test(plain) ? plain : hex(code);
      i += 2;
    } else if (ch === '?' && !inQuery) {
      inQuery = true;
      out += ch;
    } else if (inQuery && ':/?#[]@'.includes(ch)) {
      out += encodeChar(ch);
    } else if (ch > '~' || ch <= ' ') {
      const full = String.fromCodePoint(path.codePointAt(i));
      out += encodeChar(full);
      i += full.length - 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Does a rule path match a URL path? "*" is any run of octets, a final "$" anchors the end. */
export function pathMatches(rulePath, urlPath) {
  if (!rulePath) return false;
  let pattern = normalisePath(rulePath);
  const target = normalisePath(urlPath).replace(/\*/g, '%2A').replace(/\$/g, '%24');
  const anchored = pattern.endsWith('$');
  if (anchored) pattern = pattern.slice(0, -1);
  const parts = pattern.replace(/\$/g, '%24').split('*');

  if (!target.startsWith(parts[0])) return false;
  let at = parts[0].length;
  if (parts.length === 1) return !anchored || at === target.length;
  const last = parts.length - 1;
  for (let i = 1; i < last; i++) {
    const found = target.indexOf(parts[i], at);
    if (found < 0) return false;
    at = found + parts[i].length;
  }
  if (anchored) return target.length - parts[last].length >= at && target.endsWith(parts[last]);
  return target.indexOf(parts[last], at) >= 0;
}

const ruleLength = (path) => byteLength(normalisePath(path));

/** Reduce whatever the user pasted (full URL, host-less path) to path + query. */
export function toPath(input) {
  let s = input.trim();
  const abs = s.match(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*(.*)$/i);
  if (abs) s = abs[1];
  s = s.replace(/#.*$/, '');
  return s.startsWith('/') ? s : '/' + s;
}

/** Groups that apply to a token: every group naming it, otherwise every "*" group. */
export function selectGroups(parsed, agent) {
  const token = productToken(agent);
  const named = parsed.groups.filter((g) => g.agents.some((a) => a.token === token));
  if (named.length || token === '*') return { groups: named, via: named.length ? 'named' : 'none' };
  const star = parsed.groups.filter((g) => g.agents.some((a) => a.token === '*'));
  return { groups: star, via: star.length ? 'wildcard' : 'none' };
}

/**
 * Decide one URL for one crawler.
 * reason: "rule" | "no-match" | "no-group" | "robots-file"
 */
export function check(parsed, agent, urlOrPath) {
  const path = toPath(urlOrPath);
  const { groups, via } = selectGroups(parsed, agent);
  if (path === '/robots.txt') return { allowed: true, reason: 'robots-file', rule: null, via, path };
  if (via === 'none') return { allowed: true, reason: 'no-group', rule: null, via, path };

  let best = null;
  for (const rule of groups.flatMap((g) => g.rules)) {
    if (!pathMatches(rule.path, path)) continue;
    const length = ruleLength(rule.path);
    const wins = !best || length > best.length || (length === best.length && rule.type === 'allow' && best.type === 'disallow');
    if (wins) best = { ...rule, length };
  }
  if (!best) return { allowed: true, reason: 'no-match', rule: null, via, path };
  return { allowed: best.type === 'allow', reason: 'rule', rule: best, via, path };
}

/** Apple documents that Applebot follows Googlebot's rules when a file names Googlebot but not Applebot. */
const FALLBACK = { applebot: 'googlebot' };
/** Yandex says these two only obey a group that names them, never the * group. */
const NAMED_ONLY = ['yandexadditional', 'yandexadditionalbot'];

/** check(), plus the fallbacks that operators document on top of the RFC. */
export function checkCrawler(parsed, agent, urlOrPath) {
  const other = FALLBACK[productToken(agent)];
  if (other && selectGroups(parsed, agent).via !== 'named' && selectGroups(parsed, other).via === 'named') {
    return { ...check(parsed, other, urlOrPath), follows: 'Googlebot' };
  }
  const result = check(parsed, agent, urlOrPath);
  if (result.via === 'wildcard' && NAMED_ONLY.includes(productToken(agent))) return { ...result, allowed: true, reason: 'named-only', rule: null };
  return result;
}

const TYPOS = {
  useragent: 'User-agent', 'user agent': 'User-agent', 'user-agents': 'User-agent',
  dissallow: 'Disallow', dissalow: 'Disallow', disalow: 'Disallow', diasllow: 'Disallow', disallaw: 'Disallow',
  'site-map': 'Sitemap', sitemaps: 'Sitemap', alow: 'Allow',
};

export function lint(text) {
  const issues = [];
  const add = (level, line, msg) => issues.push({ level, line, msg });
  const parsed = parse(text);

  if (byteLength(text) > MAX_BYTES) add('warn', 0, 'File is over 500 KiB. Crawlers only have to read the first 500 KiB; Google ignores the rest.');
  for (const line of parsed.lines) {
    if (line.type === 'invalid') add('error', line.n, 'No “:” on this line, so it is not a rule. Start comments with #.');
    if (line.orphan) add('error', line.n, 'Rule comes before any User-agent line and will be ignored.');
    if ((line.type === 'allow' || line.type === 'disallow') && line.value && !/^[/*]/.test(line.value)) {
      add('error', line.n, 'Path must start with “/”.');
    }
    if (line.type === 'user-agent') {
      const token = productToken(line.value);
      if (!token) add('error', line.n, 'User-agent needs a product token or *.');
      else if (token !== '*' && token !== line.value.toLowerCase()) {
        add('warn', line.n, `Only the product token counts. Use “${line.value.slice(0, token.length)}”, not a full user-agent string.`);
      }
    }
    if (line.type === 'sitemap' && !/^https?:\/\/[^/\s]+/i.test(line.value)) add('error', line.n, 'Sitemap needs a full URL, including https://.');
    if (line.type === 'other') {
      if (line.key === 'crawl-delay') {
        add('warn', line.n, 'Crawl-delay is not in RFC 9309. Google, Apple and Amazon ignore it; Bing, Anthropic and Common Crawl say they honour it.');
        if (line.midGroup) add('warn', line.n, 'Crawl-delay does not close a group: without a rule after it, this User-agent joins the next group.');
      } else if (line.key === 'noindex') add('error', line.n, 'Google does not support noindex in robots.txt. Use a robots meta tag or X-Robots-Tag.');
      else if (TYPOS[line.key]) add('error', line.n, `Did you mean ${TYPOS[line.key]}?`);
      else add('info', line.n, `“${line.key}” is not in RFC 9309. Crawlers that do not know it skip it.`);
    }
  }
  for (const g of parsed.groups) {
    if (!g.rules.length) add('info', g.agents[0].n, 'Group has no Allow or Disallow line, so it allows everything.');
  }
  return issues.sort((a, b) => a.line - b.line);
}

/**
 * Build a file from form state:
 * { groups:[{agents:[..], rules:[{type,path}], delay}], blocked:[tokens], sitemaps:[..], comments }
 */
export function build(state, crawlers = []) {
  const out = [];
  for (const g of state.groups) {
    const agents = g.agents.map((a) => a.trim()).filter(Boolean);
    if (!agents.length) continue;
    agents.forEach((a) => out.push(`User-agent: ${a}`));
    for (const r of g.rules) out.push(`${r.type === 'allow' ? 'Allow' : 'Disallow'}: ${r.path.trim()}`.trimEnd());
    if (g.delay) out.push(`Crawl-delay: ${g.delay}`);
    out.push('');
  }
  const blocked = crawlers.filter((c) => state.blocked.includes(c.token));
  if (blocked.length) out.push(...blockFor(blocked, state.comments), '');
  const maps = state.sitemaps.map((s) => s.trim()).filter(Boolean);
  maps.forEach((s) => out.push(`Sitemap: ${s}`));
  while (out.length && !out[out.length - 1]) out.pop();
  return out.length ? out.join('\n') + '\n' : '';
}

export const PURPOSES = {
  training: 'AI training',
  search: 'AI search',
  user: 'User-triggered',
  other: 'Other',
};

/** One "Disallow: /" group for a list of crawlers, optionally annotated by purpose. */
export function blockFor(crawlers, comments = true) {
  const out = [];
  for (const [key, label] of Object.entries(PURPOSES)) {
    const set = crawlers.filter((c) => c.category === key);
    if (!set.length) continue;
    if (comments) out.push(`# ${label}`);
    set.forEach((c) => out.push(`User-agent: ${c.token}`));
  }
  if (out.length) out.push('Disallow: /');
  return out;
}
