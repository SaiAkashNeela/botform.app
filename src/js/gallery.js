// Template gallery: six at a time, filtered by group. Every link is already in the page's HTML.
const PAGE = 6;

export function startGallery(root) {
  const items = [...root.querySelectorAll('.tiles > li')];
  const picks = [...root.querySelectorAll('.pick')];
  const pager = root.querySelector('.pages');
  const [back, next] = pager.querySelectorAll('button');
  let group = '';
  let page = 0;

  function paint() {
    const match = items.filter((li) => !group || li.dataset.group === group);
    const last = Math.max(0, Math.ceil(match.length / PAGE) - 1);
    page = Math.min(page, last);
    items.forEach((li) => { li.hidden = true; });
    match.slice(page * PAGE, (page + 1) * PAGE).forEach((li) => { li.hidden = false; });
    picks.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.group === group)));
    pager.hidden = last === 0;
    back.disabled = page === 0;
    next.disabled = page === last;
    pager.querySelector('span').textContent = `${page * PAGE + 1}–${Math.min((page + 1) * PAGE, match.length)} of ${match.length}`;
  }

  picks.forEach((b) => b.addEventListener('click', () => {
    group = b.dataset.group;
    page = 0;
    paint();
  }));
  pager.addEventListener('click', (e) => {
    const step = Number(e.target.closest('button')?.dataset.go);
    if (!step) return;
    page += step;
    paint();
  });
  root.dataset.ready = '';
  paint();
}
