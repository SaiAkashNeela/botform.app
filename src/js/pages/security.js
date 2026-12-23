import { build, parse } from '../lib/security.js';
import { keyed } from '../lib/tint.js';
import { $, $$, actions, editor, fields, filePanel, repeatText, showMode, store } from '../lib/ui.js';

const LISTS = {
  contact: ['Contact', 'security@example.com or https://…'],
  canonical: ['Canonical URL', 'https://example.com/.well-known/security.txt'],
  policy: ['Policy URL', 'https://example.com/security-policy'],
  encryption: ['Encryption key URL', 'https://example.com/pgp-key.txt'],
  acknowledgments: ['Acknowledgments URL', 'https://example.com/thanks'],
  hiring: ['Hiring URL', 'https://example.com/jobs'],
  csaf: ['CSAF URL', 'https://example.com/.well-known/csaf/provider-metadata.json'],
};
const defaults = () => ({ mode: 'build', paste: '', contact: [''], expires: '', encryption: [''], acknowledgments: [''], languages: '', canonical: [''], policy: [''], hiring: [''], csaf: [''], bounty: '' });
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const example = () => ({ ...defaults(), contact: ['https://example.com/security/report', 'security@example.com'], expires: inDays(180), languages: 'en, de', canonical: ['https://example.com/.well-known/security.txt'], policy: ['https://example.com/security-policy'] });
const paste = `# Security contacts
Contact: security@example.com
Contact: https://example.com/report
Expires: 2024-12-31T23:59:59Z
Policy: http://example.com/security-policy
Preferred-Languages: en, de
`;

const st = store(defaults(), defaults);
const tint = keyed(false);
const panel = filePanel($('[data-file]'), { tint, ghost: `Contact: mailto:security@example.com\nExpires: ${inDays(180)}T23:59:59Z\nPolicy: https://example.com/security-policy\n` });
const sync = fields(st, change);
const ed = editor($('[data-ed]'), { tint, change: (v) => { st.state.paste = v; change(); } });

function render() {
  const { state } = st;
  showMode(state.mode);
  if (state.mode === 'check') {
    const doc = parse(state.paste);
    const list = (key) => doc.fields[key]?.map((f) => f.value).join(', ');
    const days = Math.round((doc.expires - Date.now()) / 864e5);
    ed.mark(state.paste.trim() ? doc.issues : []);
    panel.report({ text: state.paste, issues: doc.issues, facts: [
      ['Contact', list('contact') ?? 'missing'],
      ['Expires', Number.isNaN(doc.expires) ? list('expires') ?? 'missing' : `${new Date(doc.expires).toISOString().slice(0, 10)}, ${days < 0 ? `${-days} days ago` : `in ${days} days`}`],
      ['Signed', doc.signed ? 'Yes, signature not verified here' : 'No'],
    ] });
    return;
  }
  const text = build(state);
  panel.show({ text, issues: text ? parse(text).issues : [] });
}
function change() { render(); st.save(); }

function paint() {
  sync();
  ed.value = st.state.paste;
  for (const [key, [label, placeholder]] of Object.entries(LISTS)) {
    repeatText($(`#${key}`), st.state[key], { label, placeholder: `e.g. ${placeholder}`, addLabel: 'Add another', inputmode: key === 'contact' ? 'email' : 'url', change });
  }
  if (Object.keys(LISTS).slice(3).some((k) => st.state[k].some(Boolean)) || st.state.bounty) $('#more').open = true;
  render();
}
for (const b of $$('[data-days]')) b.addEventListener('click', () => { st.state.expires = inDays(+b.dataset.days); sync(); change(); });
actions(st, { example: () => (st.state.mode === 'check' ? { ...defaults(), mode: 'check', paste } : example()), defaults: () => ({ ...defaults(), mode: st.state.mode }), paint });
paint();
