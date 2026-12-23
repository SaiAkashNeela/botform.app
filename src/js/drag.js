// Drag to reorder, with pointer events so mouse, pen and finger work alike. Loaded when the builder is idle.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.23, 1, .32, 1)';

/** `items` are the movable rows in order. Calls done(from, to) once, on release. */
export function drag(start, item, items, done) {
  const from = items.indexOf(item);
  if (from < 0 || items.length < 2) return;
  const grip = start.target.closest('button');
  const { pointerId } = start;
  try { grip.setPointerCapture(pointerId); } catch { return; } // Let go before this file arrived.

  const y0 = start.clientY + window.scrollY;
  const boxes = items.map((el) => ({ top: el.offsetTop, height: el.offsetHeight }));
  const gap = boxes[1].top - boxes[0].top - boxes[0].height;
  let to = from;
  let y = start.clientY;
  let frame = 0;
  let moved = false;

  function place() {
    const shift = Math.max(boxes[0].top - boxes[from].top - 8, Math.min(y + window.scrollY - y0, boxes.at(-1).top + boxes.at(-1).height - boxes[from].top - boxes[from].height + 8));
    if (Math.abs(shift) > 3 && !moved) {
      moved = true;
      item.classList.add('lifted');
      document.body.classList.add('dragging');
    }
    if (!moved) return;
    item.style.transform = `translateY(${shift}px)`;
    // A row gives way once the dragged one covers its middle.
    const top = boxes[from].top + shift;
    const bottom = top + boxes[from].height;
    to = from;
    boxes.forEach((box, i) => {
      const middle = box.top + box.height / 2;
      if (i > from && bottom > middle) to = Math.max(to, i);
      if (i < from && top < middle) to = Math.min(to, i);
    });
    items.forEach((el, i) => {
      if (i === from) return;
      const step = boxes[from].height + gap;
      const by = i > from && i <= to ? -step : i < from && i >= to ? step : 0;
      el.style.transform = by ? `translateY(${by}px)` : '';
    });
  }

  // Near the top or bottom of the window the page follows.
  function scroll() {
    const edge = 90;
    const speed = y < edge + 60 ? (y - edge - 60) / 8 : y > window.innerHeight - edge ? (y - window.innerHeight + edge) / 8 : 0;
    if (moved && speed) {
      window.scrollBy(0, speed);
      place();
    }
    frame = requestAnimationFrame(scroll);
  }

  const onmove = (e) => { if (e.pointerId === pointerId) { y = e.clientY; place(); } };
  const onkey = (e) => { if (e.key === 'Escape') { to = from; finish(); } };

  async function finish(e) {
    if (e && e.pointerId !== pointerId) return;
    if (e?.type === 'pointercancel') to = from;
    cancelAnimationFrame(frame);
    grip.removeEventListener('pointermove', onmove);
    grip.removeEventListener('pointerup', finish);
    grip.removeEventListener('pointercancel', finish);
    window.removeEventListener('keydown', onkey);
    if (moved && !calm.matches) {
      const land = to > from
        ? boxes[to].top + boxes[to].height - boxes[from].height - boxes[from].top
        : boxes[to].top - boxes[from].top;
      await item.animate([{ transform: item.style.transform }, { transform: `translateY(${land}px)` }], { duration: 180, easing: EASE }).finished.catch(() => {});
    }
    document.body.classList.remove('dragging');
    item.classList.remove('lifted');
    items.forEach((el) => { el.style.transform = ''; });
    if (to !== from) done(from, to, '.grip');
  }

  grip.addEventListener('pointermove', onmove);
  grip.addEventListener('pointerup', finish);
  grip.addEventListener('pointercancel', finish);
  window.addEventListener('keydown', onkey);
  frame = requestAnimationFrame(scroll);
}
