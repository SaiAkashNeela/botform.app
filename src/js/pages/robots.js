import crawlers from '../data.js';
import { build, lint, PURPOSES } from '../lib/robots.js';
import { keyed } from '../lib/tint.js';
import { $, $$, actions, bound, fields, filePanel, h, repeat, repeatText, store } from '../lib/ui.js';

const everyone = (type) => [{ agents: '*', rules: [{ type, path: '/' }], delay: '' }];
const defaults = () => ({ groups: everyone('allow'), blocked: [], sitemaps: [''], comments: true });
const shape = { ...defaults(), blocked: [''] };
const example = () => ({
  groups: [{ agents: '*', rules: [{ type: 'disallow', path: '/cart/' }, { type: 'disallow', path: '/*?sort=' }, { type: 'allow', path: '/cart/help' }], delay: '' }],
  blocked: trainers(),
  sitemaps: ['https://example.com/sitemap.xml'],
  comments: true,
});

const tokens = (keep) => crawlers.filter(keep).map((c) => c.token);
/** Named for training by the operator, or gathers data that others may train on. */
const trainers = () => tokens((c) => c.category === 'training' || c.trains);
const PRESETS = {
  allow: () => ({ groups: everyone('allow'), blocked: [] }),
  training: () => ({ groups: everyone('allow'), blocked: trainers() }),
  ai: () => ({ groups: everyone('allow'), blocked: tokens((c) => !c.general) }),
  staging: () => ({ groups: everyone('disallow'), blocked: [] }),
};

const st = store(shape, defaults);
const panel = filePanel($('[data-file]'), { tint: keyed() });
const sync = fields(st, change);
const splitAgents = (s) => s.split(/[\s,]+/).filter(Boolean);

function pitfalls(state, text) {
  const issues = lint(text);
  const add = (level, msg) => issues.push({ level, line: 0, msg });
  const star = state.groups.filter((g) => splitAgents(g.agents).includes('*'));
  const starBlocks = star.some((g) => g.rules.some((r) => r.type === 'disallow' && r.path.trim()));
  const named = state.groups.flatMap((g) => splitAgents(g.agents)).filter((a) => a !== '*');
  if (star.some((g) => g.rules.some((r) => r.type === 'disallow' && r.path.trim() === '/'))) {
    add('warn', 'This asks every crawler to stay out, search engines included. It is a request, not a lock: put a password on a staging site.');
  } else if (starBlocks) add('info', 'Disallow stops crawling, not indexing. To keep a page out of results, let it be crawled and use noindex.');
  if (starBlocks && named.length) add('info', `${named.slice(0, 3).join(', ')} ${named.length > 1 ? 'have their own groups, so they skip' : 'has its own group, so it skips'} the * rules. Repeat any that should apply.`);
  const loose = crawlers.filter((c) => state.blocked.includes(c.token) && ['no', 'partial'].includes(c.honours)).map((c) => c.token);
  if (loose.length) add('warn', `Not fully bound by robots.txt, according to their operators: ${loose.join(', ')}. Block these at the server or firewall if it matters.`);
  return issues;
}

function render() {
  const { state } = st;
  const text = build({ ...state, groups: state.groups.map((g) => ({ ...g, agents: splitAgents(g.agents) })) }, crawlers);
  panel.show({ text, issues: pitfalls(state, text) });
  const now = JSON.stringify([state.groups, [...state.blocked].sort()]);
  for (const input of $$('input[name="preset"]')) {
    const p = PRESETS[input.value]();
    input.checked = now === JSON.stringify([p.groups, p.blocked.sort()]);
  }
}
function change() { render(); st.save(); }

function ruleRow(rule, remove, i) {
  return h('div', { className: 'line' },
    bound(rule, 'type', { tag: 'select', className: 'sel', label: `Rule ${i + 1} type`, options: [['disallow', 'Disallow'], ['allow', 'Allow']], change }),
    bound(rule, 'path', { label: `Rule ${i + 1} path`, placeholder: 'e.g. /private/', change }), remove);
}

function groupRow(group, remove, i) {
  const rules = h('div', { className: 'stack' });
  repeat(rules, group.rules, { row: ruleRow, blank: () => ({ type: 'disallow', path: '' }), addLabel: 'Add rule', itemLabel: 'rule', change });
  const delay = bound(group, 'delay', { label: `Crawl-delay for group ${i + 1}, in seconds`, className: 'in m num', inputmode: 'numeric', placeholder: 'none', change });
  return h('div', { className: 'grp' },
    h('div', { className: 'line' }, h('span', { className: 'pre key' }, 'User-agent'), bound(group, 'agents', { label: `User-agents of group ${i + 1}, comma separated`, placeholder: 'e.g. Googlebot, Bingbot', change }), remove),
    rules,
    h('label', { className: 'line' }, h('span', { className: 'pre key' }, 'Crawl-delay'), delay, h('span', { className: 'hint' }, 'seconds, optional')));
}

function paintBots() {
  const box = $('#bots');
  const open = $$('details[open]', box).map((d) => d.dataset.cat);
  box.replaceChildren(...Object.entries(PURPOSES).map(([cat, label]) => {
    const list = crawlers.filter((c) => c.category === cat);
    if (!list.length) return '';
    const count = h('small', {});
    const all = h('input', { type: 'checkbox', name: `all-${cat}`, 'aria-label': `Block all: ${label}` });
    const chips = list.map((c) => h('label', { className: 'chip', title: c.operator }, h('input', { type: 'checkbox', name: 'bot', value: c.token }), h('span', {}, c.token)));
    const boxes = chips.map((c) => c.firstChild);
    const tally = () => {
      const n = boxes.filter((b) => b.checked).length;
      count.textContent = n ? `${n} of ${list.length} blocked` : `${list.length} allowed`;
      all.checked = n === list.length;
      all.indeterminate = n > 0 && n < list.length;
    };
    const set = (names, on) => {
      const rest = st.state.blocked.filter((t) => !names.includes(t));
      st.state.blocked = on ? [...rest, ...names] : rest;
      tally();
      change();
    };
    boxes.forEach((b) => {
      b.checked = st.state.blocked.includes(b.value);
      b.addEventListener('change', () => set([b.value], b.checked));
    });
    all.addEventListener('change', () => {
      boxes.forEach((b) => { b.checked = all.checked; });
      set(list.map((c) => c.token), all.checked);
    });
    tally();
    return h('div', { className: 'bot-r' },
      h('label', { className: 'ck' }, all, h('span', {}, 'Block')),
      h('details', { className: 'bot-g', 'data-cat': cat, open: open.includes(cat) }, h('summary', {}, h('span', {}, label), count), h('div', { className: 'chips' }, chips)));
  }));
}

function paint() {
  const { state } = st;
  sync();
  paintBots();
  repeat($('#groups'), state.groups, { row: groupRow, blank: () => ({ agents: '', rules: [{ type: 'disallow', path: '' }], delay: '' }), addLabel: 'Add group', itemLabel: 'group', change });
  repeatText($('#sitemaps'), state.sitemaps, { label: 'Sitemap URL', addLabel: 'Add sitemap', placeholder: 'e.g. https://example.com/sitemap.xml', inputmode: 'url', change });
  render();
}

for (const input of $$('input[name="preset"]')) {
  input.addEventListener('change', () => { st.replace({ ...st.state, ...PRESETS[input.value]() }); paint(); });
}
actions(st, { example, defaults, paint });
paint();
