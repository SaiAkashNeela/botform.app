import { build, read } from '../lib/sitemap.js';
import { markup } from '../lib/tint.js';
import { $, actions, download, editor, fields, filePanel, h, plural, store } from '../lib/ui.js';

const defaults = () => ({ urls: '', lastmod: '', extra: false, freq: 'weekly', priority: '0.5' });
const example = () => ({ ...defaults(), urls: 'https://example.com/ 2026-11-30\nhttps://example.com/pricing\nhttps://example.com/blog/first-post 2026-03-14\nhttps://example.com/search?q=a&page=2\nhttps://example.com/über-uns\n' });

const st = store(defaults(), defaults);
const panel = filePanel($('[data-file]'), { tint: markup, type: 'application/xml', ghost: build(read('https://example.com/\nhttps://example.com/about 2026-11-30'))[0].text });
const sync = fields(st, change);
const line = (l) => {
  const m = l.match(/^(\s*\S+?)([\s,;]+\d{4}\S*)?\s*$/);
  return m ? [['tu', m[1]], ['tk', m[2] ?? '']] : [['tv', l]];
};
const ed = editor($('[data-ed]'), { tint: line, change: (v) => { st.state.urls = v; later(); } });
const pick = $('#file');
let files = [];
let result = { issues: [] };
let timer;

/** Big lists take a moment, so wait for a pause in typing. */
function later() {
  if (st.state.urls.length < 200000) return change();
  clearTimeout(timer);
  timer = setTimeout(change, 300);
}

function show() {
  const f = files[Math.max(0, pick.selectedIndex)];
  const note = f?.urls ? plural(f.urls, 'URL') : f ? `Index of ${plural(files.length - 1, 'sitemap')}` : '';
  const listing = result.issues.map((i) => ({ ...i, msg: i.line ? `Input line ${i.line}: ${i.msg}` : i.msg, line: 0 }));
  panel.show({ name: f?.name ?? 'sitemap.xml', text: f?.text ?? '', issues: listing.slice(0, 50), note });
  if (!f && listing.length) panel.fail(listing.slice(0, 50));
}
function render() {
  const { urls, lastmod, extra, freq, priority } = st.state;
  $('#extra').hidden = !extra;
  result = read(urls);
  ed.mark(result.issues);
  files = build(result, { lastmod, freq: extra ? freq : '', priority: extra ? priority : '' });
  const many = files.length > 1;
  $('#split').hidden = !many;
  if (many) {
    pick.replaceChildren(...files.map((f) => h('option', {}, f.index ? `${f.name} (index)` : f.name)));
    $('#all').textContent = `Download all ${files.length}`;
  } else pick.replaceChildren();
  show();
}
function change() { render(); st.save(); }
function paint() { sync(); ed.value = st.state.urls; render(); }

pick.addEventListener('change', show);
$('#all').addEventListener('click', () => files.forEach((f, i) => setTimeout(() => download(f.name, f.text, 'application/xml'), i * 350)));
actions(st, { example, defaults, paint });
paint();
