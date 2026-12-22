import crawlers from '../data.js';
import { checkCrawler, lint, parse, productToken } from '../lib/robots.js';
import { keyed } from '../lib/tint.js';
import { $, actions, editor, fields, h, plural, store } from '../lib/ui.js';

const PER_PAGE = 12;
const defaults = () => ({ text: '', url: '/', who: 'ai', custom: 'Googlebot, Bingbot' });
const SAMPLE = `User-agent: *
Disallow: /search
Disallow: /*.pdf$
Allow: /search/about

# AI training
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: CCBot
Disallow: /
Allow: /press/

Sitemap: https://example.com/sitemap.xml
`;
const example = () => ({ ...defaults(), text: SAMPLE, url: 'https://example.com/press/2026/launch.pdf' });

const st = store(defaults(), defaults);
const sync = fields(st, change);
const ed = editor($('[data-ed]'), { tint: keyed(), change: (v) => { st.state.text = v; change(); } });
const list = $('#results');
let page = 0;
let picked = null;
let issues = [];

const operators = Object.fromEntries(crawlers.map((c) => [productToken(c.token), c.operator]));

function why(r) {
  const group = r.follows ? `follows the ${r.follows} group` : { named: 'own group', wildcard: 'falls back to *', none: '' }[r.via];
  if (r.reason === 'robots-file') return ['/robots.txt itself is always allowed', ''];
  if (r.reason === 'named-only') return ['Ignores the * group', 'has to be named'];
  if (r.reason === 'no-group') return ['No group applies', ''];
  if (r.reason === 'no-match') return ['No rule matches', group];
  return [`L${r.rule.n}  ${r.rule.type === 'allow' ? 'Allow' : 'Disallow'}: ${r.rule.path}`, group];
}

function select(token, line) {
  picked = token;
  for (const b of list.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.t === token);
  ed.markLine(issues, line);
  if (line) ed.reveal(line);
}

function render() {
  const { text, url, who, custom } = st.state;
  $('#custom').hidden = who !== 'custom';
  const parsed = parse(text);
  issues = lint(text);
  const agents = who === 'ai' ? crawlers.map((c) => c.token) : [...new Set(custom.split(/[\s,]+/).filter(Boolean))];
  const results = agents.map((token) => ({ token, ...checkCrawler(parsed, token, url) }));
  const blocked = results.filter((r) => !r.allowed).length;
  const verdict = $('#sum');
  const words = !agents.length ? 'No agents to test' : !blocked ? `All ${agents.length} allowed` : blocked === agents.length ? `All ${agents.length} blocked` : `${blocked} blocked, ${agents.length - blocked} allowed`;
  if (verdict.textContent !== words) verdict.textContent = words;
  verdict.dataset.v = !agents.length ? 'idle' : blocked ? 'error' : 'ok';
  $('#path').textContent = results[0]?.path ?? '';

  const pages = Math.max(1, Math.ceil(results.length / PER_PAGE));
  page = Math.min(page, pages - 1);
  list.replaceChildren(...results.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((r) => {
    const [rule, group] = why(r);
    return h('li', {}, h('button', { type: 'button', className: 'res', 'data-t': r.token, 'data-v': r.allowed ? 'ok' : 'error', 'aria-pressed': 'false', onclick: () => select(r.token, r.rule?.n) },
      h('b', {}, r.allowed ? 'Allowed' : 'Blocked'),
      h('span', { className: 'res-t' }, r.token, h('small', {}, operators[productToken(r.token)] ?? '')),
      h('span', { className: 'res-r' }, h('code', {}, rule), h('small', {}, group))));
  }));
  $('#pager').hidden = pages < 2;
  $('#pageno').textContent = `${page * PER_PAGE + 1} to ${Math.min(results.length, (page + 1) * PER_PAGE)} of ${results.length}`;
  $('#prev').disabled = page === 0;
  $('#next').disabled = page === pages - 1;

  const current = results.find((r) => r.token === picked) ?? results.find((r) => r.rule) ?? results[0];
  const onPage = current && list.querySelector(`[data-t="${CSS.escape(current.token)}"]`);
  ed.markLine(issues, current?.rule?.n);
  onPage?.setAttribute('aria-pressed', 'true');

  const real = issues.filter((i) => i.level !== 'info');
  $('#lint').replaceChildren(...real.slice(0, 8).map((i) => h('li', { className: i.level }, h('b', {}, i.line ? `L${i.line}` : '–'), h('span', {}, i.msg))),
    ...(real.length > 8 ? [h('li', {}, h('b', {}), h('span', {}, `And ${plural(real.length - 8, 'more line')} with problems, marked in the margin.`))] : []));
}
function change() { render(); st.save(); }
function paint() { sync(); ed.value = st.state.text; picked = null; page = 0; render(); }

$('#prev').addEventListener('click', () => { page--; render(); });
$('#next').addEventListener('click', () => { page++; render(); });
actions(st, { example, defaults, paint });
paint();
