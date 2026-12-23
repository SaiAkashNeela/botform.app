// Ten bot faces, drawn on a 64 grid. Colours and moods live in css/faces.css.
// Every head is a flat shape on a darker "lip"; eyes and mouths share one line weight.

const W = 3.6;
const lite = 'f-lite';
const ink = 'f-ink';

const p = (cls, d, w = 0, extra = '') =>
  `<path class="${cls}" d="${d}"${w ? ` stroke-width="${w}"` : ''}${extra}/>`;
const line = (cls, d, w = W) => p(`${cls} f-line`, d, w);
const dot = (cls, x, y, r, ry = r) => `<ellipse class="${cls}" cx="${x}" cy="${y}" rx="${r}" ry="${ry}"/>`;
const g = (cls, inner) => `<g class="${cls}">${inner}</g>`;

// Head plus the darker lip that sits under it.
const head = (d, w = 0, drop = 3) =>
  p('f-deep', d, w, ` transform="translate(0 ${drop})"`) + p('f-head', d, w);

// Two eyes: open (blinks), glad (arcs) and one worried brow.
const eyes = (c, x, y, gap, r = 3.5, ry = 5.2) => {
  const a = x - gap, b = x + gap, w = Math.min(4.6, gap - 3);
  const arc = (cx) => `M${cx - w} ${y + 1.6}q${w}-${w * 1.5} ${w * 2} 0`;
  return g('f-look', g('f-eyes',
    g('f-open', dot(c, a, y, r, ry) + g('f-tilt', dot(c, b, y, r, ry))) +
    line(`${c} f-glad`, arc(a) + arc(b)))) +
    line(`${c} f-brow`, `M${b - 4} ${y - ry - 3.6}l8 2`, 3);
};

const smile = (x, y, w, k = 0.9) => `M${x - w} ${y}q${w} ${w * k} ${w * 2} 0`;

// Four mouths, one per mood. A face may bring its own resting smile and grin.
const mouth = (c, x, y, w = 6, rest = smile(x, y, w), grin) =>
  line(`${c} f-rest`, rest) +
  line(`${c} f-hum`, `M${x + 0.5} ${y + 1.5}h4`) +
  (grin || p(`${c} f-grin`, `M${x - w - 1} ${y - 1}h${w * 2 + 2}q-.6 ${w * 1.45}-${w + 1} ${w * 1.45}t-${w + 1}-${w * 1.45}z`, 2.4)) +
  line(`${c} f-oops`, `M${x - 5.5} ${y + 2.6}c3-4.6 6.5 2.6 11-1.4`);

const wide = (c, x, y, w) => line(`${c} f-grin`, smile(x, y, w, 1.35), 4.2);
const rays = (d) => line('f-spark f-rays', d, 2.4);

const DRAW = {
  pip: () =>
    head('M24 5H40C51 5 56 10 56 21V32C56 43 51 48 40 48H27L14.5 57.4C12.6 58.8 11 58 11 55.8V44C9 41 8 37 8 32V21C8 10 13 5 24 5Z') +
    eyes(lite, 32, 19.5, 9) +
    mouth(lite, 32, 35, 6, 'M22 33.5l6.6 7q6-7.5 14.4-10.5',
      line(`${lite} f-grin`, 'M20 32l8.6 9q7-9 16.4-12', 4.8)),

  lou: () =>
    head('M32 7L57 31L32 55L7 31Z', 9) +
    dot(lite, 32, 27, 14.5) +
    g('f-look', g('f-eyes', g('f-open', dot(ink, 32, 27, 7.5) + dot(lite, 34.6, 24.2, 2.2)) +
      line(`${ink} f-glad`, 'M24 30q8-11 16 0', 4.2))) +
    g('f-brow', p('f-head', 'M21 16A15.4 15.4 0 0 1 47 23.4Z') + line('f-deep', 'M22 16L45.6 22.6', 3)) +
    mouth(lite, 32, 47.5, 4),

  wren: () =>
    head('M18.5 9H45.5L59 30.5L45.5 52H18.5L5 30.5Z', 6) +
    dot('f-deep', 32, 30.5, 20) + dot(lite, 32, 31.8, 18) +
    eyes(ink, 32, 28.5, 8, 3.3, 3.9) +
    mouth(ink, 32, 37, 5, 'M27 37.5q6 3.8 10.5-1', wide(ink, 32, 36.5, 7)),

  tal: () =>
    head('M14 16H50V47C50 54 45 58 32 58S14 54 14 47Z') +
    p('f-head', 'M11 16C12 7 20 3 32 3S52 7 53 16Z') +
    '<rect class="f-deep" x="8" y="14" width="48" height="6" rx="3"/>' +
    '<rect class="f-ink" x="19" y="24" width="26" height="29" rx="8"/>' +
    eyes(lite, 32, 35, 6.2, 2.8, 4.6) + mouth(lite, 32, 44, 4.5),

  sage: () =>
    g('f-wag', line('f-deep', 'M32 22Q32 15 31 11', 3.6) +
      p('f-head', 'M31 12C29 4 21 1.5 14 3.5C16 11 23 14.5 31 12Z') +
      p('f-deep', 'M31.5 13C32 7 38 3.5 45 5C44 11.5 38 15 31.5 13Z')) +
    p('f-head', 'M9 55V42C9 27 18 18 32 18S55 27 55 42V55Z') +
    '<rect class="f-deep" x="5" y="52" width="54" height="8" rx="4"/>' +
    eyes(lite, 32, 32.5, 9) + mouth(lite, 32, 42, 5),

  marlo: () =>
    g('f-wag', line('f-deep', 'M42 18L51 7', 3.6) + dot('f-spark f-bulb', 52, 6.5, 4)) +
    rays('M44.5 4l-2.5-1.5M59 10l2 1.5') +
    head('M14 15H50C56 15 59 18 59 24V48C59 54 56 57 50 57H14C8 57 5 54 5 48V24C5 18 8 15 14 15Z') +
    '<rect class="f-ink" x="11" y="20.5" width="42" height="6.5" rx="3.25"/>' +
    line('f-spark f-needle', 'M41 22.5v2.5', 3) +
    eyes(lite, 23.5, 38, 8, 3.3, 4.9) + mouth(lite, 23.5, 47.5, 4.5) +
    dot('f-deep', 47.5, 43, 7) + line(lite, 'M47.5 43l2.4-3.2', 3),

  tuck: () =>
    head('M8 5L27 18H52L54 55H22L11.6 45.5Z', 4) +
    p('f-deep', 'M37 18H53L60 34Z', 4) + p('f-deep', 'M11.6 45.5L22 55V46.5Z', 4.3) +
    eyes(lite, 32.5, 33.5, 9) + mouth(lite, 32.5, 44, 5.5, 'M27.5 44.5q6 4.5 11-1',
      line(`${lite} f-grin`, 'M27.5 43q7.2 9.6 13.6-1.4', 4.4)),

  chai: () =>
    line('f-deep', 'M16 25C2 21 2 43 13 43', 5) +
    line('f-head', 'M45 46C57 44 50 28 59 22', 6.5) +
    head('M22 17H40C46 17 46 20 47 26L50 46C51 52 48 55 43 55H19C14 55 11 52 12 46L15 26C16 20 16 17 22 17Z') +
    p('f-deep', 'M19 17C19 11 43 11 43 17Z', 3) + dot('f-spark f-bulb', 31, 8, 3.8) +
    eyes(lite, 31, 31, 8) + mouth(lite, 31, 41.5, 5, undefined, wide(lite, 31, 41, 6.5)),

  rye: () =>
    g('f-pop', p('f-spark', 'M17 28V18C10 16 11 6 21 6C26 6 28 7.5 32 7.5S38 6 43 6C53 6 54 16 47 18V28Z')) +
    line('f-deep', 'M59 32v11', 5) +
    head('M18 22H46C54 22 57 27 57 35V47C57 53 54 56 48 56H16C10 56 7 53 7 47V35C7 27 10 22 18 22Z') +
    line('f-deep', 'M16 25.5H48', 3.6) +
    eyes(lite, 32, 38, 13, 3.5, 4.6) + mouth(lite, 32, 43.5, 5.5),

  fitz: () =>
    head('M32 14C48 14 57 22 56 35L54.5 46C53.5 54 49 57 42 57H22C15 57 10.5 54 9.5 46L8 35C7 22 16 14 32 14Z') +
    g('f-wag', line('f-spark', 'M54.4 4.5l2.2-2.8M58.8 7.8l2.2-2.8', 2.7) +
      p('f-deep', 'M7.5 35C2 17 14 5 31 6C41 6.5 47 10 53.5 3.5L60 8.5C59.5 17 52 22 40 22C27 22 14 23 7.5 35Z') +
      line('f-head', 'M12 20.5C19 11 32 10.5 49 12M13 26C22 16.5 36 17 47 16.5', 2)) +
    eyes(lite, 32, 34.5, 9) + mouth(lite, 32, 45, 5.5, 'M27 44.5q5 5 11 .5'),

};

export const FACES = [
  { id: 'pip', name: 'Pip' },
  { id: 'lou', name: 'Lou' },
  { id: 'wren', name: 'Wren' },
  { id: 'tal', name: 'Tal' },
  { id: 'sage', name: 'Sage' },
  { id: 'marlo', name: 'Marlo' },
  { id: 'tuck', name: 'Tuck' },
  { id: 'chai', name: 'Chai' },
  { id: 'rye', name: 'Rye' },
  { id: 'fitz', name: 'Fitz' },
];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const wrap = (cls, id, title, inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" class="${cls}" data-face="${id}" ` +
  `${title ? 'role="img"' : 'aria-hidden="true"'} stroke-width="0" stroke-linecap="round" stroke-linejoin="round">` +
  `${title ? `<title>${esc(title)}</title>` : ''}${inner}</svg>`;

export function faceSVG(id, { title } = {}) {
  const key = Object.hasOwn(DRAW, id) ? id : 'pip';
  return wrap('face', key, title, g('f-all', DRAW[key]().replace(/\d+\.\d{3,}/g, (n) => +(+n).toFixed(2))));
}

// Pip as a logo mark: three shapes, bold enough for 16px.
export function markSVG({ title } = {}) {
  return wrap('face face-mark', 'pip', title,
    p('f-head', 'M22 4H42C54 4 60 10 60 22V34C60 46 54 52 42 52H28L13 61.5C10.5 63 8 62 8 59V47C5 44 4 39 4 34V22C4 10 10 4 22 4Z') +
    p(`${lite} f-line`, 'M20 15v6.5M44 15v6.5', 7.6) +
    p(`${lite} f-line`, 'M19 35.5l9 8l18-10.5', 7));
}
