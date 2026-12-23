// Home: a real form beside the Sheet it fills.
import { createChat, h } from './chat.js';
import { FACES } from './faces.js';
import { startGallery } from './gallery.js';
import { normalize } from './schema.js';

const COLORS = { pip: 'viridian', lou: 'cobalt', wren: 'moss', tal: 'graphite', sage: 'moss', marlo: 'clay', tuck: 'clay', chai: 'ochre', rye: 'rose', fitz: 'sea' };
const SLUGS = { 'Contact form': 'contact-form', 'Event RSVP': 'event-rsvp', 'Customer feedback': 'customer-feedback', 'Job application': 'job-application' };

const demo = (id) => normalize({
  v: 1,
  title: 'What should we build first?',
  bot: { name: FACES.find((f) => f.id === id).name, face: id, color: COLORS[id] },
  hello: 'Hi, I’m {bot}. I’m a form, just chattier. Answer me and watch the Sheet.'.replace('{bot}', FACES.find((f) => f.id === id).name),
  qs: [
    { id: 'q1', type: 'choice', text: 'What should we build first?', key: 'Building', options: Object.keys(SLUGS) },
    { id: 'q2', type: 'text', text: 'Good pick. And your name?', key: 'Name', hint: 'First name is fine' },
    { id: 'q3', type: 'rating', text: 'Nice to meet you, {Name}. How do you feel about ordinary forms?', key: 'Likes forms', max: 5, low: 'Not a fan', high: 'Love them', rules: [{ op: 'gte', value: '4', to: 'q5' }] },
    { id: 'q4', type: 'say', text: 'Same. That’s why I exist.' },
    { id: 'q5', type: 'say', text: 'Your row is in the Sheet. A real form does this for everyone who answers.' },
  ],
});

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const rows = [...document.querySelectorAll('#sheet tbody tr:not(.keys)')];
const COLUMN = { Name: 2, Building: 3, 'Likes forms': 4 };
let row = 0;

const cell = (key) => rows[row].cells[COLUMN[key]];

/** The answer leaves its bubble and settles into its cell. */
function drop(question, value, bubble) {
  const td = cell(question.key);
  if (!td) return;
  if (!rows[row].cells[1].textContent) {
    rows[row].cells[1].textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  const text = String(value);
  if (calm.matches || !bubble) {
    td.textContent = text;
    return;
  }
  const ghost = h('span', { class: 'ghost', 'aria-hidden': 'true', dir: 'auto' }, text);
  document.body.append(ghost);
  const from = bubble.getBoundingClientRect();
  const to = td.getBoundingClientRect();
  const size = ghost.getBoundingClientRect();
  const x0 = from.left + from.width / 2 - size.width / 2;
  const y0 = from.top + from.height / 2 - size.height / 2;
  const x1 = to.left + 8;
  const y1 = to.top + to.height / 2 - size.height / 2;
  ghost.animate([
    { transform: `translate(${x0}px, ${y0}px)`, opacity: 0 },
    { transform: `translate(${x0 + (x1 - x0) * .06}px, ${y0 - 18}px)`, opacity: 1, offset: .22, easing: 'cubic-bezier(.77, 0, .175, 1)' },
    { transform: `translate(${x1}px, ${y1}px)`, opacity: 1 },
  ], { duration: 780, delay: 160, fill: 'backwards', easing: 'cubic-bezier(.23, 1, .32, 1)' }).finished.finally(() => {
    ghost.remove();
    td.textContent = text;
    td.classList.remove('hit');
    requestAnimationFrame(() => td.classList.add('hit'));
  });
}

const buttons = [...document.querySelectorAll('.who')];
let form = demo('pip');

const chat = createChat(document.querySelector('#chat'), form, {
  onanswer: drop,
  ending(current, answers) {
    const slug = SLUGS[answers.q1];
    return {
      ask: `Shall we make yours, ${answers.q2}?`,
      nodes: [h('div', { class: 'acts' },
        h('a', { class: 'btn send', href: `/build/#t=${slug}` }, `Make my ${answers.q1 === 'Event RSVP' ? 'event RSVP' : answers.q1.toLowerCase()}`),
        h('button', { type: 'button', class: 'btn', onclick: again }, 'Answer again'))],
    };
  },
});

function again() {
  // A second answer is a second row, as it would be in the real thing.
  row = (row + 1) % rows.length;
  [...rows[row].cells].slice(1).forEach((td) => { td.textContent = ''; });
  chat.restart({ greet: false });
}

buttons.forEach((b) => b.addEventListener('click', () => {
  buttons.forEach((other) => other.setAttribute('aria-pressed', String(other === b)));
  form = demo(b.dataset.face);
  chat.form = form;
  const started = Object.keys(chat.answers).length;
  if (!started) chat.restart();
  b.dataset.mood = 'happy';
  setTimeout(() => { b.dataset.mood = 'neutral'; }, 900);
}));

chat.restart();
startGallery(document.querySelector('#gallery'));
