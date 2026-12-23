import crawlers from '../data.js';
import { blockFor } from '../lib/robots.js';
import { $, $$, copy, encodeState, reserve } from '../lib/ui.js';

const PER_PAGE = matchMedia('(max-width: 45.99rem)').matches ? 8 : 12;
const rows = $$('tr[data-t]');
const info = Object.fromEntries(crawlers.map((c) => [c.token, c]));
const text = Object.fromEntries(crawlers.map((c) => [c.token, `${c.token} ${c.operator} ${c.purpose}`.toLowerCase()]));
const picked = new Set();
let page = 0;

function render() {
  const q = $('#q').value.trim().toLowerCase();
  const cat = $('input[name="cat"]:checked').value;
  const hits = rows.filter((r) => text[r.dataset.t].includes(q) && (!cat || info[r.dataset.t].category === cat));
  const pages = Math.max(1, Math.ceil(hits.length / PER_PAGE));
  page = Math.min(page, pages - 1);
  const shown = new Set(hits.slice(page * PER_PAGE, (page + 1) * PER_PAGE));
  rows.forEach((r) => { r.hidden = !shown.has(r); });
  $('#none').hidden = hits.length > 0;
  $$('[data-pageno]').forEach((el) => { el.textContent = hits.length ? `${page * PER_PAGE + 1}–${page * PER_PAGE + shown.size} of ${hits.length}` : 'No matches'; });
  $$('[data-step]').forEach((b) => { b.disabled = +b.dataset.step < 0 ? page === 0 : page === pages - 1; });
  const all = $('#pick-all');
  const on = hits.filter((r) => picked.has(r.dataset.t)).length;
  all.checked = on > 0 && on === hits.length;
  all.indeterminate = on > 0 && on < hits.length;
  all.onchange = () => {
    hits.forEach((r) => { picked[all.checked ? 'add' : 'delete'](r.dataset.t); });
    bar();
    render();
  };
  rows.forEach((r) => { $('input', r).checked = picked.has(r.dataset.t); });
}

function bar() {
  $('#bar').hidden = !picked.size;
  $('#count').textContent = `${picked.size} selected`;
  $('#names').textContent = [...picked].join(', ');
  $('#open').href = `/robots-txt-generator/#s=${encodeState({ blocked: [...picked] })}`;
}

$('#q').addEventListener('input', () => { page = 0; render(); });
$$('input[name="cat"]').forEach((i) => i.addEventListener('change', () => { page = 0; render(); }));
$$('[data-step]').forEach((b) => b.addEventListener('click', () => { page += +b.dataset.step; render(); }));
$('.dir').addEventListener('change', (e) => {
  if (e.target.name !== 'pick') return;
  picked[e.target.checked ? 'add' : 'delete'](e.target.value);
  bar();
  render();
});
$('#copy').addEventListener('click', (e) => copy(blockFor(crawlers.filter((c) => picked.has(c.token))).join('\n') + '\n', e.currentTarget));
$('#clear').addEventListener('click', () => { picked.clear(); bar(); render(); $('#q').focus(); });
reserve($('#bar'));
render();
