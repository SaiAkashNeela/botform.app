// Builds dist/ from src/. No dependencies: node build.mjs
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { bubbles } from './src/js/engine.js';
import { FACES, faceSVG, markSVG } from './src/js/faces.js';
import { normalize, TYPES } from './src/js/schema.js';

const SITE = 'https://botform.app';
const REPO = 'https://github.com/SaiAkashNeela/botform.app';
const AUTHOR = 'https://github.com/SaiAkashNeela';
const PILOTFOX = 'ba7a2e1uaik3kjhr';
// Turnstile's public key. Cloudflare's test key, 1x00000000000000000000AA, works on localhost: TURNSTILE_SITEKEY=… node build.mjs
const SITEKEY = process.env.TURNSTILE_SITEKEY ?? '0x4AAAAAAG-AukVM7UeXb7bL';
const OUT = 'dist';

const read = (path) => readFileSync(path, 'utf8');
const list = (dir, ext) => readdirSync(dir).filter((f) => f.endsWith(ext)).sort();
const hash = (...parts) => parts.reduce((h, part) => h.update(part), createHash('sha256')).digest('hex').slice(0, 10);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

function write(path, content) {
  mkdirSync(dirname(join(OUT, path)), { recursive: true });
  writeFileSync(join(OUT, path), content);
}

// Comments and indentation go; the code itself stays as written, so what ships can be read.
const slimJS = (code) => code.replace(/^[ \t]*\/\*\*?[\s\S]*?\*\/[ \t]*\n/gm, '').replace(/^[ \t]*\/\/.*\n/gm, '').replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n').trimStart();
const slimCSS = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/ ?([{};,>]) ?/g, '$1').replace(/: /g, ':').replace(/;}/g, '}').trim();

rmSync(OUT, { recursive: true, force: true });
cpSync('src/static', OUT, { recursive: true });

// ── Assets. Every script sits in one folder named after its contents, so relative imports keep working.

const fonts = {};
for (const file of list('src/static/assets/fonts', '.woff2')) {
  const name = file.replace('.woff2', `-${hash(readFileSync(`src/static/assets/fonts/${file}`))}.woff2`);
  cpSync(`src/static/assets/fonts/${file}`, `${OUT}/assets/fonts/${name}`);
  rmSync(`${OUT}/assets/fonts/${file}`);
  fonts[file] = `/assets/fonts/${name}`;
}

const js = Object.fromEntries(list('src/js', '.js').map((f) => [f, slimJS(read(`src/js/${f}`))]));
const script = read('src/apps-script/Code.gs');
const templates = list('src/templates', '.json')
  .map((f) => JSON.parse(read(`src/templates/${f}`)))
  .map((t) => ({ ...t, form: normalize(t.form) }))
  .sort((a, b) => a.order - b.order);

const JS = `/assets/${hash(...Object.values(js), script, ...templates.map((t) => json(t.form)))}`;
for (const [file, code] of Object.entries(js)) if (file !== 'widget.js') write(`${JS}/${file}`, code);
if (js['widget.js']) write('widget.js', js['widget.js']);
write(`${JS}/data/script.txt`, script);
for (const t of templates) write(`${JS}/data/${t.slug}.json`, json(t.form));

const styles = new Map();
function stylesheet(names) {
  const key = names.join(' ');
  if (!styles.has(key)) {
    const css = slimCSS(names.map((n) => read(`src/css/${n}.css`)).join('\n'))
      .replace(/\/assets\/fonts\/([\w-]+\.woff2)/g, (_, f) => fonts[f]);
    const path = `/assets/${names.at(-1)}-${hash(css)}.css`;
    write(path, css);
    styles.set(key, path);
  }
  return styles.get(key);
}

/** A script plus everything it imports up front, so the browser fetches them side by side. */
function graph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const [, dep] of js[entry].matchAll(/^import [^\n]*?from '\.\/([\w.-]+)'/gm)) graph(dep, seen);
  return seen;
}

// ── Pieces shared by pages

const opening = (t) => bubbles(t.form.hello)[0].replace(/\{[^}|]*\|?([^}]*)\}/g, '$1');

const tile = (t) => `<li data-group="${esc(t.group)}"><a class="tile" href="/templates/${t.slug}/" data-color="${t.form.bot.color}">
<span class="hi" data-mood="neutral">${faceSVG(t.form.bot.face)}<span class="bub bot">${esc(opening(t))}</span></span>
<b>${esc(t.name)}</b><span class="blurb">${esc(t.blurb)}</span></a></li>`;

const groups = [...new Set(templates.map((t) => t.group))];
const gallery = () => `<div class="gal" id="gallery">
<div class="picks" role="group" aria-label="Show templates for">${['All', ...groups].map((g, i) => `<button type="button" class="pick" aria-pressed="${i === 0}" data-group="${i ? esc(g) : ''}">${esc(g)}</button>`).join('')}</div>
<ul class="tiles">${templates.map(tile).join('\n')}</ul>
<div class="pages"><button type="button" class="btn" data-go="-1">Previous</button><span aria-live="polite"></span><button type="button" class="btn" data-go="1">Next</button></div>
</div>`;

/** The chat as it stands before any script runs: the bot and its first line, so the box is never empty. */
const opener = ({ bot, hello }) => `<div id="chat" class="chat" data-color="${bot.color}" data-mood="neutral">
<div class="top"><b>${esc(bot.name)}</b></div>
<div class="log"><div class="flow served"><div class="mate" aria-hidden="true">${faceSVG(bot.face)}</div><div class="bub bot">${esc(opening({ form: { hello } }))}</div></div></div></div>`;

const PIECES = {
  opener: () => opener({ bot: { name: 'Pip', face: 'pip', color: 'viridian' }, hello: 'Hi, I’m Pip. I’m a form, just chattier. Answer me and watch the Sheet fill in.' }),
  mark: () => markSVG(),
  face: (id, mood = 'neutral') => `<span class="fc" data-mood="${mood}">${faceSVG(id)}</span>`,
  faces: () => FACES.map((f) => `<button type="button" class="who" data-face="${f.id}" aria-pressed="${f.id === 'pip'}" aria-label="${f.name}" data-mood="neutral">${faceSVG(f.id)}</button>`).join(''),
  gallery,
  starts: () => templates.map((t) => `<button type="button" class="pick" data-slug="${t.slug}">${esc(t.name)}</button>`).join(''),
  footer: () => footer,
  repo: () => REPO,
  sitekey: () => SITEKEY,
  count: () => String(templates.length),
};
const fill = (html) => html.replace(/\{\{(\w+)(?::(\w+))?(?::(\w+))?\}\}/g, (all, name, one, two) => {
  if (!PIECES[name]) throw new Error(`Unknown piece ${all}`);
  return PIECES[name](one, two);
});

const LINKS = '<a href="/templates/">Templates</a><a href="/guides/google-sheets/">Google Sheets guide</a><a href="/guides/email/">Email guide</a><a href="/guides/webhook/">Webhook guide</a><a href="/typeform-alternative/">Compared with Typeform</a><a href="/google-forms-alternative/">Compared with Google Forms</a><a href="/about/">About</a><a href="/privacy/">Privacy</a>';

const header = (path) => {
  const link = (href, label, more = '') => `<a href="${href}"${path === href ? ' aria-current="page"' : ''}${more}>${label}</a>`;
  return `<a class="jump" href="#main">Skip to content</a>
<header class="head"><a class="logo" href="/" aria-label="BotForm home">${markSVG()}<span>BotForm</span></a>
<nav aria-label="Main">${link('/templates/', 'Templates', ' class="wide"')}${link('/guides/google-sheets/', 'Connect a Sheet', ' class="wide"')}<a class="btn primary" href="/build/">Make a form</a>
<button type="button" class="burger" popovertarget="menu" aria-label="Menu"><i></i></button></nav>
<nav class="menu" id="menu" popover aria-label="All pages">${LINKS}</nav></header>`;
};

const footer = `<footer class="base"><nav aria-label="More">
${LINKS}
</nav><p>Built by <a href="${AUTHOR}" rel="author noopener">Sai Akash Neela</a>. <a href="${REPO}" rel="noopener">Open source (MIT)</a>.</p></footer>`;

// ── Structured data: only what the page itself says.

const APP = {
  '@type': 'WebApplication', '@id': `${SITE}/#app`, name: 'BotForm', url: `${SITE}/`,
  description: 'Forms that work like a chat with a friendly bot. Answers go to the form owner’s email, Google Sheet or any app that takes a webhook.',
  applicationCategory: 'BusinessApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript',
  isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  license: 'https://opensource.org/license/mit', author: { '@type': 'Person', name: 'Sai Akash Neela', url: AUTHOR },
};

function structured(page) {
  const out = [];
  if (page.path === '/') out.push({ '@type': 'WebSite', '@id': `${SITE}/#site`, name: 'BotForm', url: `${SITE}/`, inLanguage: 'en-GB' }, APP);
  if (page.path === '/build/') out.push(APP);
  const asked = [...page.body.matchAll(/<details class="q"><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)];
  if (asked.length) {
    out.push({ '@type': 'FAQPage', mainEntity: asked.map(([, q, a]) => ({ '@type': 'Question', name: text(q), acceptedAnswer: { '@type': 'Answer', text: text(a) } })) });
  }
  const trail = page.path.split('/').filter(Boolean);
  if (trail.length && !page.noindex) {
    const crumbs = [['BotForm', '/'], ...(trail[0] === 'templates' && trail[1] ? [['Templates', '/templates/']] : []), [page.crumb ?? page.title.split(' | ')[0], page.path]];
    out.push({ '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });
  }
  return out.length ? `<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': out })}</script>` : '';
}

// ── Page shell

// True of every share picture, so the Worker never has to change it.
const ALT = 'The BotForm logo beside a short chat between a friendly bot and a person';

const pages = [];

function render(page) {
  const { path, title, desc } = page;
  if (title.length > 60) throw new Error(`${path}: title is ${title.length} characters`);
  if (page.updated && !/^20\d\d-\d\d-\d\d$/.test(page.updated)) throw new Error(`${path}: updated is not a date`);
  if (desc.length > 155) throw new Error(`${path}: description is ${desc.length} characters`);
  const url = SITE + path;
  const css = stylesheet((page.css ?? 'tokens faces site').split(' '));
  const mods = page.js ? [...graph(`${page.js}.js`)] : [];
  const image = `${SITE}/og/${page.og ?? 'home'}.png`;
  const head = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1${page.bare === 'f' ? ', viewport-fit=cover, interactive-widget=resizes-content' : ''}">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#f3f6f7">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${page.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`}
<link rel="preload" href="${fonts['onest-latin.woff2']}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${css}">
${mods.map((m) => `<link rel="modulepreload" href="${JS}/${m}">`).join('\n')}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BotForm">
<meta property="og:title" content="${esc(title.split(' | ')[0])}">
<meta property="og:description" content="${esc(desc)}">
${page.noindex ? '' : `<meta property="og:url" content="${url}">`}
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${ALT}">
<meta name="twitter:image:alt" content="${ALT}">
<meta name="twitter:card" content="summary_large_image">
${structured(page)}
${page.tidy ? `<script src="${JS}/${page.tidy}.js"></script>\n` : ''}<script defer src="https://pilotfox.app/api/s.js" data-site="${PILOTFOX}"></script>
</head>`;
  const foot = `${page.js ? `<script type="module" src="${JS}/${page.js}.js"></script>\n` : ''}</body>\n</html>\n`;
  const body = page.bare
    ? `<body class="${page.bare}">\n${page.body}\n`
    : `<body>\n${header(path)}\n<main id="main">\n${page.body}\n</main>\n${footer}\n`;
  write(path.endsWith('/') ? `${path}index.html` : path, `${head}\n${body}${foot}`.replace(/\n{2,}/g, '\n'));
  pages.push(page);
}

for (const file of list('src/pages', '.html')) {
  const source = read(`src/pages/${file}`);
  const [front, meta] = /^<!--\n([\s\S]*?)\n-->\n/.exec(source);
  const page = Object.fromEntries(meta.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]));
  render({ ...page, body: fill(source.slice(front.length)).trim() });
}

// ── One page per template

const shown = (q) => `<li><span>${esc(q.text.replace(/\{([^}|]*)[^}]*\}/g, '[$1]'))}</span>${q.type === 'say' ? '' : ` <small>${TYPES[q.type]}${q.required ? '' : ', optional'}</small>`}</li>`;

for (const [i, t] of templates.entries()) {
  const more = [1, 2, 3].map((n) => templates[(i + n) % templates.length]);
  render({
    path: `/templates/${t.slug}/`, title: t.title, desc: t.desc, updated: t.updated, crumb: t.name, og: `t-${t.slug}`,
    css: 'tokens faces chat site template', js: 'template',
    body: `<article class="tpl" data-color="${t.form.bot.color}">
<div class="about">
<p class="back"><a href="/templates/">All templates</a></p>
<h1>${esc(t.h1)}</h1>
<p class="lede">${esc(t.lede)}</p>
<p class="acts"><a class="btn primary" href="/build/#t=${t.slug}">Make a form from this</a></p>
<ul class="ticks">${t.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
</div>
<section class="try hug" aria-label="Try the ${esc(t.name.toLowerCase())} form">${opener(t.form)}</section>
</article>
<section class="under">
<details><summary>All ${t.form.qs.filter((q) => q.type !== 'say').length} questions in this form</summary><ol class="qlist">${t.form.qs.map(shown).join('')}</ol></details>
${t.faq.map(([q, a]) => `<details class="q"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
<details class="q"><summary>Where do the answers go?</summary><p>To your email, your Google Sheet, or any app that takes a webhook, such as Zapier, Make or n8n. Setup guides: <a href="/guides/google-sheets/">Google Sheets</a>, <a href="/guides/email/">email</a> and <a href="/guides/webhook/">webhooks</a>.</p></details>
</section>
<section class="next"><h2>More templates</h2><ul class="tiles">${more.map(tile).join('')}</ul></section>
<script type="application/json" id="form">${json(t.form)}</script>`,
  });
}

// ── Files for machines

const open = pages.filter((p) => !p.noindex);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${open.map((p) => `<url><loc>${SITE}${p.path}</loc>${p.updated ? `<lastmod>${p.updated}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);

const entry = (p) => `- [${p.title.split(' | ')[0]}](${SITE}${p.path}): ${p.desc}`;
const pick = (test) => open.filter((p) => test(p.path)).map(entry).join('\n');
write('llms.txt', `# BotForm

> A free, open-source form builder. The form runs as a chat with a bot, and answers go to the form owner's email, their Google Sheet, or any app that takes a webhook (Zapier, Make, n8n and others). No account. BotForm sets no limit on answers; Google, Cloudflare and other services in between have their own.

How it works: a form gets a short link, ${SITE}/f/ plus 7 characters, and is stored on Cloudflare until its maker deletes the link. A long link holds the whole form after the # sign instead, and isn't saved as a short link. Either link opens a page that runs the chat in the browser.

Where answers go: for Google Sheets, the owner pastes a short Apps Script into their own Sheet, deploys it as a web app and uses its address as the webhook; the respondent's browser posts to it directly, as it does for Zapier. Email and other webhooks pass through a small open-source Cloudflare Worker, which doesn't store the answers. Email comes from forms@mail.botform.app, and the owner verifies their address once with a 6-digit code. Webhooks receive JSON, documented at ${SITE}/guides/webhook/.

What's recorded: the site uses PilotFox analytics with session replay, on forms too. Typed input is masked, but tapped choices are recorded as clicks, and answers shown in the chat appear in replays. Global Privacy Control opts out. Details: ${SITE}/privacy/

What it doesn't do: file uploads, payments, a hosted dashboard, or team accounts. A form can't be changed after its link is shared; editing makes a new link.

## Use it

${pick((p) => p === '/' || p === '/build/' || p === '/templates/' || p.startsWith('/guides/'))}

## Templates

${pick((p) => /^\/templates\/./.test(p))}

## Comparisons

${pick((p) => p.endsWith('-alternative/'))}

## Optional

${pick((p) => p === '/about/' || p === '/privacy/')}
- [Source code](${REPO}): MIT licence. Plain HTML, CSS and JavaScript, plus the Worker in worker/.
`);

console.log(`Built ${pages.length} pages into ${OUT}/ (${basename(JS)})`);
