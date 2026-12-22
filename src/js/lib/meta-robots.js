// Robots meta tag and X-Robots-Tag: rules, output formats and warnings. No DOM in here.

/** Which rules Google and Bing document. Anything not listed for an engine is simply not in its docs. */
export const RULES = {
  noindex: { google: true, bing: true },
  nofollow: { google: true },
  nosnippet: { google: true, bing: true },
  noarchive: { bing: true },
  nocache: { bing: true },
  notranslate: { google: true },
  noimageindex: { google: true },
  indexifembedded: { google: true },
};

/** Form state to an ordered list of rule strings. */
export function rules(state) {
  const on = (k) => state.on.includes(k);
  const out = [];
  if (on('noindex') && on('nofollow') && state.none) out.push('none');
  else for (const k of ['noindex', 'nofollow']) if (on(k)) out.push(k);
  for (const k of ['indexifembedded', 'nosnippet', 'noarchive', 'nocache', 'noimageindex', 'notranslate']) if (on(k)) out.push(k);
  if (/^(-1|\d+)$/.test(state.snippet.trim())) out.push(`max-snippet:${+state.snippet}`);
  if (state.image) out.push(`max-image-preview:${state.image}`);
  if (/^(-1|\d+)$/.test(state.video.trim())) out.push(`max-video-preview:${+state.video}`);
  if (state.until) out.push(`unavailable_after: ${state.until}`);
  return out;
}

/** Every (bot, value) pair the form asks for. Microsoft's AI preferences are only defined for Bingbot. */
export function directives(state) {
  const list = [];
  const main = rules(state);
  const ai = [state.training && `ai-training:${state.training}`, state.grounding && `ai-grounding:${state.grounding}`].filter(Boolean);
  if (main.length) list.push({ bot: state.bot, value: main.join(', ') });
  if (ai.length) list.push({ bot: 'bingbot', value: ai.join(', ') });
  return list;
}

const header = ({ bot, value }) => (bot === 'robots' ? value : `${bot}: ${value}`);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "pdf, .docx" to ["pdf", "docx"]. */
export const extensions = (s) => s.split(/[\s,]+/).map((e) => e.replace(/^\*?\./, '')).filter((e) => /^[\w-]+$/.test(e));
export const folder = (s) => `/${s.trim().replace(/^\/+|\/+$/g, '')}/`.replace('//', '/');

const indent = (lines) => lines.map((l) => `  ${l}`);

export const FORMATS = {
  meta: { name: 'robots-meta.html', label: 'Meta tag' },
  header: { name: 'x-robots-tag.txt', label: 'Header' },
  cloudflare: { name: '_headers', label: 'Cloudflare Pages' },
  netlify: { name: '_headers', label: 'Netlify' },
  nginx: { name: 'x-robots-tag.conf', label: 'nginx' },
  apache: { name: '.htaccess', label: 'Apache' },
};

export function build(state, format) {
  const list = directives(state);
  if (!list.length) return '';
  const headers = list.map(header);
  const exts = extensions(state.ext);
  const scope = state.scope === 'ext' && !exts.length ? 'all' : state.scope;
  let out;

  if (format === 'meta') out = list.map((d) => `<meta name="${d.bot}" content="${d.value}">`);
  else if (format === 'header') out = headers.map((v) => `X-Robots-Tag: ${v}`);
  else if (format === 'cloudflare' || format === 'netlify') {
    const paths = scope === 'ext' ? exts.map((e) => `/*.${e}`) : [scope === 'folder' ? `${folder(state.folder)}*` : '/*'];
    out = paths.flatMap((p) => [p, ...indent(headers.map((v) => `X-Robots-Tag: ${v}`))]);
  } else if (format === 'nginx') {
    const add = headers.map((v) => `add_header X-Robots-Tag "${v}";`);
    if (scope === 'all') out = add;
    else {
      const where = scope === 'ext' ? `~* \\.${exts.length > 1 ? `(${exts.map(escapeRe).join('|')})` : escapeRe(exts[0])}$` : folder(state.folder);
      out = [`location ${where} {`, ...indent(add), '}'];
    }
  } else {
    // "set" replaces an earlier value, so the second header has to be added.
    const set = headers.map((v, i) => `Header ${i ? 'add' : 'set'} X-Robots-Tag "${v}"`);
    if (scope === 'all') out = set;
    else if (scope === 'ext') out = [`<FilesMatch "\\.${exts.length > 1 ? `(${exts.map(escapeRe).join('|')})` : escapeRe(exts[0])}$">`, ...indent(set), '</FilesMatch>'];
    else out = [`<Location "${folder(state.folder)}">`, ...indent(set), '</Location>'];
  }
  return out.join('\n') + '\n';
}

export function warnings(state, format) {
  const issues = [];
  const add = (level, msg) => issues.push({ level, line: 0, msg });
  const on = (k) => state.on.includes(k);
  const google = state.bot.startsWith('googlebot');
  const bing = state.bot === 'bingbot';

  if (on('indexifembedded') && !on('noindex')) add('error', 'indexifembedded does nothing without noindex.');
  if (on('nosnippet') && /^[1-9]|^-1/.test(state.snippet.trim())) add('warn', 'nosnippet and max-snippet disagree. Google applies the stricter one: no snippet.');
  if (on('noarchive') && on('nocache')) add('warn', 'With both noarchive and nocache, Bing applies nocache, the looser one. Pick one.');
  for (const k of ['snippet', 'video']) {
    if (state[k].trim() && !/^(-1|\d+)$/.test(state[k].trim())) add('error', `max-${k === 'video' ? 'video-preview' : 'snippet'} takes a whole number, 0 or -1.`);
  }
  const noGoogle = Object.keys(RULES).filter((k) => on(k) && !RULES[k].google);
  const noBing = [...Object.keys(RULES).filter((k) => on(k) && !RULES[k].bing), ...(state.until ? ['unavailable_after'] : [])];
  if (google && noGoogle.length) add('warn', `Google ignores ${noGoogle.join(' and ')}.`);
  else if (state.bot === 'robots' && noGoogle.length) add('info', `${noGoogle.join(' and ')}: Bing reads it, Google ignores it.`);
  if (bing && noBing.length) add('warn', `Bing's documentation does not list ${noBing.join(', ')}.`);
  if (state.until && state.until <= new Date().toISOString().slice(0, 10)) add('warn', 'unavailable_after is not in the future, so the page drops out of results now.');
  if ((on('noarchive') || on('nocache')) && !state.training && !state.grounding) add('info', 'From 1 March 2027 Bing stops reading noarchive and nocache as AI preferences. Use the Microsoft AI options below.');
  if (state.training || state.grounding) add('info', 'Microsoft starts honouring ai-training and ai-grounding on 1 February 2027.');
  if (on('noindex')) add('info', 'Do not also block the page in robots.txt. A crawler that cannot fetch it never sees noindex.');
  if (format === 'apache' && state.scope === 'folder') add('info', '<Location> works in the server config or a virtual host, not in .htaccess.');
  return issues;
}
