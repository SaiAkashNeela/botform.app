// Zero-dependency static build: src/ + data/ -> dist/. Usage: node build.mjs
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCrawler, parse } from './src/js/lib/robots.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');
const SITE = 'https://botform.app';
const REPO = 'https://github.com/SaiAkashNeela/botform.app';
const AUTHOR = 'https://github.com/SaiAkashNeela';

const read = (...p) => readFileSync(join(...p), 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const walk = (dir) => readdirSync(dir).sort().flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const write = (path, body) => {
  mkdirSync(dirname(join(DIST, path)), { recursive: true });
  writeFileSync(join(DIST, path), body);
};

const NAV = [
  ['/robots-txt-generator/', 'robots.txt'],
  ['/robots-txt-tester/', 'tester'],
  ['/ai-crawlers/', 'crawlers'],
  ['/llms-txt-generator/', 'llms.txt'],
  ['/security-txt-generator/', 'security.txt'],
  ['/sitemap-xml-generator/', 'sitemap.xml'],
  ['/ads-txt-generator/', 'ads.txt'],
  ['/meta-robots-generator/', 'meta robots'],
];

const crawlers = JSON.parse(read(ROOT, 'data/ai-crawlers.json'));
const crawlerModule = `export default ${JSON.stringify(crawlers)};\n`;

// ── Assets go in a folder named after the hash of their contents, so they can be cached forever.
const cssMin = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '').replace(/\s*([{};,])\s*/g, '$1').replace(/;}/g, '}');
const css = cssMin(read(SRC, 'css/site.css'));
const jsFiles = walk(join(SRC, 'js')).map((p) => [relative(join(SRC, 'js'), p), read(p)]);
const hash = createHash('sha256');
[css, crawlerModule, ...jsFiles.flat()].forEach((s) => hash.update(s));
const V = `/assets/${hash.digest('hex').slice(0, 10)}`;

rmSync(DIST, { recursive: true, force: true });
cpSync(join(SRC, 'static'), DIST, { recursive: true });
write(`${V}/site.css`, css);
write(`${V}/data.js`, crawlerModule);
for (const [name, body] of jsFiles) write(`${V}/${name}`, body);
write('data/ai-crawlers.json', JSON.stringify(crawlers, null, 2) + '\n');

/** Every module a page script pulls in, so the browser can fetch them in one go. */
function moduleGraph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const source = entry === 'data.js' ? '' : jsFiles.find(([n]) => n === entry)?.[1];
  if (source === undefined) throw new Error(`Missing module ${entry}`);
  for (const [, spec] of source.matchAll(/^(?:import|export)[^'"]*from\s+'(\.[^']+)'/gm)) {
    moduleGraph(join(dirname(entry), spec), seen);
  }
  return seen;
}

const LOGO = '<svg viewBox="0 0 27 20" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M7 1.5H1.5v17H7M20 1.5h5.5v17H20"/><path d="M9.7 7.5v5M17.3 7.5v5" stroke-width="3.2"/></svg>';

const ACTS = '<div class="acts"><button type="button" class="btn bare" data-act="example">Example</button><button type="button" class="btn bare" data-act="reset">Reset</button><button type="button" class="btn bare" data-act="link">Copy link</button></div>';

const panel = (args) => {
  const { file, where, dock = 'dock', label = 'File preview', formats = '' } = args;
  return `<section class="file ${dock}" data-file aria-label="${esc(label)}">
<div class="file-h"><span class="file-n" data-name>${esc(file)}</span><span class="file-t"><button type="button" class="btn file-x" data-expand aria-expanded="false"><span class="w">Expand</span><span class="n">More</span></button><button type="button" class="btn go" data-copy disabled>Copy</button><button type="button" class="btn" data-dl disabled><span class="w">Download</span><span class="n">Save</span><span class="vh"> ${esc(file)}</span></button></span></div>
${formats}<div class="file-s"><span class="verdict" data-verdict data-v="idle" role="status" aria-live="polite">Empty</span><span data-size></span></div>
<div class="file-b" data-body tabindex="0" role="region" aria-label="${esc(file)} contents"></div>
<ul class="issues" data-issues aria-label="Problems"></ul>
<p class="file-w" data-where>${where}</p>
</section>`;
};

const editor = ({ id, label, placeholder = '' }) => `<div class="ed" data-ed><div class="ed-back" aria-hidden="true"><div class="ed-in"></div></div><div class="ed-num" aria-hidden="true"><div class="ed-in"></div></div><textarea id="${id}" name="${id}" aria-label="${esc(label)}" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" placeholder="${esc(placeholder)}"></textarea></div>`;

function faqHtml(faq) {
  const item = ([q, a]) => `<details class="q"><summary>${q}</summary><div>${a}</div></details>`;
  const half = Math.ceil(faq.length / 2);
  return `<div class="qs"><div class="col">${faq.slice(0, half).map(item).join('')}</div><div class="col">${faq.slice(half).map(item).join('')}</div></div>`;
}

function jsonLd(meta, url) {
  const person = { '@type': 'Person', name: 'Sai Akash Neela', url: AUTHOR };
  const graph = [];
  if (meta.path === '/') {
    graph.push({ '@type': 'WebSite', name: 'BotForm', url, description: meta.description, inLanguage: 'en', author: person });
  } else if (meta.app) {
    graph.push({
      '@type': 'WebApplication', name: meta.app, url, description: meta.description, inLanguage: 'en',
      applicationCategory: 'DeveloperApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript',
      isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, author: person,
      license: 'https://opensource.org/license/mit',
    });
  } else {
    graph.push({ '@type': 'WebPage', name: meta.title.replace(/ \| BotForm$/, ''), url, description: meta.description, inLanguage: 'en' });
  }
  if (meta.faq) {
    const strip = (h) => h.replace(/<\/(p|li)>/g, ' ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    graph.push({ '@type': 'FAQPage', mainEntity: meta.faq.map(([q, a]) => ({ '@type': 'Question', name: strip(q), acceptedAnswer: { '@type': 'Answer', text: strip(a) } })) });
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

function layout(meta, body) {
  const url = SITE + meta.path;
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === meta.path ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const current = NAV.find(([href]) => href === meta.path)?.[1] ?? 'All tools';
  const scripts = meta.js ? [...moduleGraph(`pages/${meta.js}.js`)].reverse() : [];
  const notes = meta.faq ? `<section class="notes"><h2>${meta.notesTitle ?? 'Worth knowing'}</h2>${faqHtml(meta.faq)}${meta.sources ? `<p class="src">Checked ${meta.checked} against ${meta.sources.map(([n, u]) => `<a href="${u}">${n}</a>`).join(', ')}.</p>` : ''}</section>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script defer src="https://pilotfox.app/api/s.js" data-site="ba7a2e1uaik3kjhr"></script>
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#f6fafc">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
${meta.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="BotForm">
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="BotForm: fill in a form, get the file bots read.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(meta.title)}">
<meta name="twitter:description" content="${esc(meta.description)}">
<meta name="twitter:image" content="${SITE}/og.png">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/assets/fonts/schibsted-grotesk-latin-v1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/jetbrains-mono-latin-v1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${V}/site.css">
${scripts.map((s) => (s.startsWith('pages/') ? `<script type="module" src="${V}/${s}"></script>` : `<link rel="modulepreload" href="${V}/${s}">`)).join('\n')}
<script type="application/ld+json">${jsonLd(meta, url)}</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="/">${LOGO}<span>botform</span></a>
<nav class="tabs" aria-label="Tools">${nav}</nav>
<details class="menu"><summary>${current}</summary><nav aria-label="Tools">${nav}</nav></details>
</div></header>
<main id="main" class="wrap">
${body.trim()}
${notes}
</main>
<footer class="foot"><div class="wrap">
<p>What you type stays in this browser.</p>
<a href="/about/">About</a><a href="/privacy/">Privacy</a><a href="${REPO}">Open source (MIT)</a><a href="${AUTHOR}">Built by Sai Akash Neela</a>
</div></footer>
</body>
</html>
`;
}

// ── Pages: a JSON head between --- lines, then HTML with {{macro {...json}}} calls.
const macros = {
  acts: () => ACTS,
  panel,
  editor,
  robotsFile: () => {
    const lines = read(SRC, 'static/robots.txt').trimEnd().split('\n');
    return lines.map((l, i) => {
      const m = l.match(/^([\w-]+:)(.*)$/);
      const inner = l.startsWith('#') ? `<span class="tc">${esc(l)}</span>` : m ? `<span class="tk">${m[1]}</span><span class="${/http/.test(m[2]) ? 'tu' : 'tv'}">${esc(m[2])}</span>` : '';
      return `<div class="ln" data-n="${i + 1}"><span>${inner}</span></div>`;
    }).join('');
  },
  crawlersAllowed: () => {
    const own = parse(read(SRC, 'static/robots.txt'));
    const blocked = crawlers.filter((c) => !checkCrawler(own, c.token, '/').allowed);
    if (blocked.length) throw new Error(`static/robots.txt blocks ${blocked.map((c) => c.token).join(', ')}`);
    return String(crawlers.length);
  },
  crawlerCount: () => String(crawlers.length),
  crawlerRows: () => crawlers.map((c, i) => macros.crawlerRow(c, i >= 12)).join('\n'),
  crawlerRow: (c, hidden) => {
    const cat = { training: 'AI training', search: 'AI search', user: 'User-triggered', other: 'Other' }[c.category];
    const hon = { yes: 'Yes', no: 'No', partial: 'Partly', unstated: 'Not stated' }[c.honours];
    return `<tr data-t="${esc(c.token)}"${hidden ? ' hidden' : ''}><td class="c-k"><label class="ck"><input type="checkbox" name="pick" value="${esc(c.token)}"><span class="vh">Select ${esc(c.token)}</span></label></td><td class="c-t"><code>${esc(c.token)}</code><small>${esc(c.operator)}</small></td><td class="c-c">${cat}</td><td class="c-p">${esc(c.purpose)}${c.ua ? `<details class="ua"><summary>User-agent string</summary><code>${esc(c.ua)}</code></details>` : ''}</td><td class="c-h"><b data-h="${c.honours}">${hon}</b>${c.honoursNote ? `<small>${esc(c.honoursNote)}</small>` : ''}</td><td class="c-d"><a href="${esc(c.docs)}">Docs<span class="vh"> for ${esc(c.token)}</span></a><small>Checked <time>${c.verified}</time></small></td></tr>`;
  },
};

const pages = [];
for (const file of walk(join(SRC, 'pages')).filter((p) => p.endsWith('.html'))) {
  const m = read(file).match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${file}: missing head`);
  const meta = JSON.parse(m[1]);
  const body = m[2].replace(/\{\{(\w+)(?:\s+(\{[\s\S]*?\}))?\}\}/g, (_, name, args) => {
    if (!macros[name]) throw new Error(`${file}: unknown macro ${name}`);
    return macros[name](args ? JSON.parse(args) : {});
  });
  if (meta.title.length > 60) throw new Error(`${file}: title is ${meta.title.length} chars`);
  if (meta.description.length > 155) throw new Error(`${file}: description is ${meta.description.length} chars`);
  write(meta.path === '/404.html' ? '404.html' : `${meta.path.slice(1)}index.html`, layout(meta, body));
  if (!meta.noindex) pages.push(meta);
}

pages.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `  <url><loc>${SITE}${p.path}</loc></url>`).join('\n')}\n</urlset>\n`);

const link = (p) => `- [${p.app ?? p.title.replace(/ \| BotForm$/, '')}](${SITE}${p.path}): ${p.description}`;
write('llms.txt', `# BotForm

> Free, static, open-source forms that write the small text files crawlers read: robots.txt, llms.txt, security.txt, sitemap.xml, ads.txt and robots meta tags. Everything runs in the browser; nothing typed is uploaded.

## Tools

${pages.filter((p) => p.app).map(link).join('\n')}

## Data

- [AI crawler data](${SITE}/data/ai-crawlers.json): The crawler directory as JSON: token, operator, purpose, robots.txt policy, official docs URL, date checked.

## About

${pages.filter((p) => !p.app && p.path !== '/').map(link).join('\n')}
- [Source code](${REPO}): MIT licensed.
`);

console.log(`Built ${pages.length + 1} pages, ${jsFiles.length} modules, assets in ${V}`);
