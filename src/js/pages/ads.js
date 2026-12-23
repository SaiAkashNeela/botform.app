import { build, parse, VARIABLES } from '../lib/ads.js';
import { ads } from '../lib/tint.js';
import { $, actions, bound, editor, fields, filePanel, h, repeat, showMode, store } from '../lib/ui.js';

const row = () => ({ domain: '', account: '', rel: 'DIRECT', cert: '' });
const defaults = () => ({ mode: 'build', kind: 'ads.txt', paste: '', none: false, rows: [row()], vars: [{ name: 'OWNERDOMAIN', value: '' }] });
const example = () => ({
  ...defaults(),
  kind: st.state.kind,
  rows: [{ domain: 'greenadexchange.com', account: 'XF7342', rel: 'DIRECT', cert: '5jyxf8k54' }, { domain: 'redssp.com', account: '57013', rel: 'RESELLER', cert: '' }],
  vars: [{ name: 'OWNERDOMAIN', value: 'example.com' }, { name: 'MANAGERDOMAIN', value: 'yellowmediamanager.com, FR' }],
});
const paste = `# ads.txt for example.com
greenadexchange.com, XF7342, DIRECT, 5jyxf8k54
https://redssp.com/, 57013, RESELLER
blueadexchange.com, XF436
greenadexchange.com, XF7342, direct
OWNERDOMAIN=www.example.com
`;

const st = store(defaults(), defaults);
const panel = filePanel($('[data-file]'), { tint: ads, ghost: 'greenadexchange.com, XF7342, DIRECT, 5jyxf8k54\nredssp.com, 57013, RESELLER\n\nOWNERDOMAIN=example.com\n' });
const sync = fields(st, change);
const ed = editor($('[data-ed]'), { tint: ads, change: (v) => { st.state.paste = v; change(); } });

function render() {
  const { state } = st;
  showMode(state.mode);
  $('#kind-where').textContent = `/${state.kind}`;
  if (state.mode === 'check') {
    const doc = parse(state.paste, state.kind);
    ed.mark(doc.issues);
    panel.report({ name: state.kind, text: state.paste, issues: doc.issues, facts: [['Direct', String(doc.direct)], ['Reseller', String(doc.reseller)], ['Ad systems', String(doc.systems.size)], ['Variables', String(doc.vars)]] });
    return;
  }
  const filled = state.rows.some((r) => r.domain.trim() || r.account.trim());
  $('#none').disabled = filled;
  const text = build(state);
  const { issues } = parse(text, state.kind);
  if (state.kind === 'app-ads.txt' && state.vars.some((v) => v.name === 'SUBDOMAIN' && v.value.trim())) issues.push({ level: 'info', line: 0, msg: 'SUBDOMAIN left out: app-ads.txt does not use it.' });
  panel.show({ name: state.kind, text, issues });
}
function change() { render(); st.save(); }

function rowOf(r, remove, i) {
  const n = i + 1;
  return h('div', { className: 'ad' },
    bound(r, 'domain', { label: `Seller ${n} ad system domain`, placeholder: 'e.g. adsystem.com', inputmode: 'url', change }),
    bound(r, 'account', { label: `Seller ${n} account ID`, placeholder: 'Account ID', change }),
    bound(r, 'rel', { tag: 'select', className: 'sel', label: `Seller ${n} relationship`, options: [['DIRECT', 'DIRECT'], ['RESELLER', 'RESELLER']], change }),
    bound(r, 'cert', { label: `Seller ${n} certification ID, optional`, placeholder: 'Cert ID, optional', change }),
    remove);
}
const HINT = { OWNERDOMAIN: 'example.com', MANAGERDOMAIN: 'manager.com, FR', INVENTORYPARTNERDOMAIN: 'partner.com', SUBDOMAIN: 'blog.example.com', CONTACT: 'https://example.com/contact' };
function varOf(v, remove, i) {
  const value = bound(v, 'value', { label: `Variable ${i + 1} value`, placeholder: `e.g. ${HINT[v.name]}`, change });
  const name = bound(v, 'name', { tag: 'select', className: 'sel m', label: `Variable ${i + 1}`, options: Object.keys(VARIABLES).map((k) => [k, k]), change: () => { value.placeholder = `e.g. ${HINT[v.name]}`; change(); } });
  return h('div', { className: 'line' }, name, value, remove);
}
function paint() {
  sync();
  ed.value = st.state.paste;
  repeat($('#rows'), st.state.rows, { row: rowOf, blank: row, addLabel: 'Add seller', itemLabel: 'seller', change });
  repeat($('#vars'), st.state.vars, { row: varOf, blank: () => ({ name: 'CONTACT', value: '' }), addLabel: 'Add variable', itemLabel: 'variable', change });
  render();
}
actions(st, { example: () => (st.state.mode === 'check' ? { ...defaults(), kind: st.state.kind, mode: 'check', paste } : example()), defaults: () => ({ ...defaults(), mode: st.state.mode, kind: st.state.kind }), paint });
paint();
