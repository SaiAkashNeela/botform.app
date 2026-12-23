import { build, checkForm, lint, parse } from '../lib/llms.js';
import { markdown } from '../lib/tint.js';
import { $, actions, bound, editor, fields, filePanel, h, repeat, showMode, store } from '../lib/ui.js';

const link = () => ({ name: '', url: '', notes: '' });
const section = () => ({ name: '', summary: '', links: [link()] });
const defaults = () => ({ mode: 'build', paste: '', name: '', summary: '', base: '', details: '', sections: [{ ...section(), name: 'Docs' }] });
const example = () => ({
  ...defaults(),
  name: 'Fernwood',
  summary: 'Fernwood is a plant-care API: species data, watering schedules and a webhook that fires when something is thirsty.',
  details: 'All endpoints return JSON. Dates are UTC.',
  sections: [
    { name: 'Docs', summary: '', links: [{ name: 'Quick start', url: 'https://example.com/docs/start.md', notes: 'API key and first request' }, { name: 'Species endpoint', url: 'https://example.com/docs/species.md', notes: 'Fields, filters, paging' }] },
    { name: 'Policies', summary: '', links: [{ name: 'Rate limits', url: 'https://example.com/docs/limits.md', notes: '' }] },
  ],
});
const paste = `# Fernwood
> Fernwood is a plant-care API.

## Docs
- [Quick start](https://example.com/docs/start.md): API key and first request
* [Species](https://example.com/docs/species.md)
- Rate limits, see the website

## Optional
- [Changelog](https://example.com/changes.md) - what moved
`;

const isBlank = (s) => JSON.stringify({ ...s, mode: '', paste: '' }) === JSON.stringify({ ...defaults(), mode: '', paste: '' });

const st = store(defaults(), defaults);
const panel = filePanel($('[data-file]'), { tint: markdown, type: 'text/markdown', ghost: '# Your project\n\n> One or two sentences on what it is and who it is for.\n\n## Docs\n\n- [Quick start](https://example.com/start.md): What this page covers\n' });
const sync = fields(st, change);
const ed = editor($('[data-ed]'), { tint: markdown, change: (v) => { st.state.paste = v; change(); } });

function render() {
  const { state } = st;
  showMode(state.mode);
  if (state.mode === 'check') {
    const doc = parse(state.paste);
    ed.mark(state.paste.trim() ? doc.issues : []);
    panel.report({ text: state.paste, issues: doc.issues, facts: [['Name', doc.name || 'missing'], ['Summary', doc.summary || 'none'], ['Sections', doc.sections.map((s) => `${s.name} (${s.links})`).join(', ') || 'none'], ['Links', String(doc.links)]] });
    return;
  }
  // An untouched form shows the sample, not a list of what is missing.
  const text = isBlank(state) ? '' : build(state);
  panel.show({ text, issues: text ? [...checkForm(state), ...lint(text)] : [] });
}
function change() { render(); st.save(); }

function linkRow(item, remove, i) {
  return h('div', { className: 'lnk' },
    bound(item, 'name', { label: `Link ${i + 1} name`, className: 'in', placeholder: 'Page name', autocapitalize: 'on', change }),
    bound(item, 'url', { label: `Link ${i + 1} URL`, placeholder: 'e.g. https://example.com/page.md', inputmode: 'url', change }),
    bound(item, 'notes', { label: `Link ${i + 1} notes`, className: 'in', placeholder: 'Notes, optional', autocapitalize: 'on', change }),
    remove);
}
function sectionRow(s, remove, i) {
  const links = h('div', { className: 'stack' });
  repeat(links, s.links, { row: linkRow, blank: link, addLabel: 'Add link', itemLabel: 'link', change });
  return h('div', { className: 'grp' },
    h('div', { className: 'line' }, h('span', { className: 'pre' }, '##'), bound(s, 'name', { label: `Section ${i + 1} name`, className: 'in', placeholder: 'Section name', autocapitalize: 'on', change }), remove),
    links);
}
function paint() {
  sync();
  ed.value = st.state.paste;
  repeat($('#sections'), st.state.sections, { row: sectionRow, blank: section, addLabel: 'Add section', itemLabel: 'section', change });
  render();
}
actions(st, { example: () => (st.state.mode === 'check' ? { ...defaults(), mode: 'check', paste } : example()), defaults: () => ({ ...defaults(), mode: st.state.mode }), paint });
paint();
