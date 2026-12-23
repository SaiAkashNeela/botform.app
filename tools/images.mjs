// Draws the favicons and the pictures shown when a link is shared: node tools/images.mjs
// Needs Chromium. Set CHROMIUM to its path if it isn't /snap/bin/chromium. The results are committed.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { faceSVG, markSVG } from '../src/js/faces.js';

const CHROMIUM = process.env.CHROMIUM ?? '/snap/bin/chromium';
const STATIC = resolve('src/static');
// Snap builds of Chromium can only write inside their own folder.
const base = CHROMIUM.startsWith('/snap/') ? join(homedir(), 'snap/chromium/common') : homedir();
const work = mkdtempSync(join(base, 'botform-images-'));
const read = (path) => readFileSync(path, 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

function draw(html, width, height, out) {
  writeFileSync(join(work, 'page.html'), html);
  execFileSync(CHROMIUM, ['--headless=new', '--no-sandbox', '--hide-scrollbars', '--default-background-color=00000000', '--virtual-time-budget=1500', '--allow-file-access-from-files', `--user-data-dir=${join(work, 'profile')}`, `--window-size=${width},${height}`, `--screenshot=${join(work, 'out.png')}`, `file://${work}/page.html`], { stdio: 'ignore' });
  copyFileSync(join(work, 'out.png'), join(STATIC, out));
}

const tokens = read('src/css/tokens.css').replaceAll('/assets/fonts/', `file://${STATIC}/assets/fonts/`);
const page = (css, body) => `<!doctype html><meta charset="utf-8"><style>${tokens}${read('src/css/faces.css')}.face *{animation:none!important;transition:none!important}${css}</style>${body}`;

// ── Icons

const COLORS = { 'f-head': '#007f54', 'f-lite': '#f7fbfa' };
const flat = (svg) => svg.replace(/ (?:class|data-face|aria-hidden)="[^"]*"/g, (all) => {
  const fill = Object.entries(COLORS).find(([name]) => all.includes(name))?.[1];
  if (!fill) return '';
  return all.includes('f-line') ? ` fill="none" stroke="${fill}"` : ` fill="${fill}" stroke="${fill}"`;
});
const icon = flat(markSVG());
writeFileSync(join(STATIC, 'favicon.svg'), `${icon}\n`);
const square = (size, pad, background) => page(`html,body{background:${background};scrollbar-gutter:auto}body{width:${size}px;height:${size}px;display:grid;place-items:center}svg{width:${size - pad * 2}px;height:${size - pad * 2}px}`, icon);
draw(square(32, 0, 'transparent'), 32, 32, 'favicon-32.png');
draw(square(180, 30, '#f3f6f7'), 180, 180, 'apple-touch-icon.png');
draw(square(192, 26, '#f3f6f7'), 192, 192, 'icon-192.png');
draw(square(512, 70, '#f3f6f7'), 512, 512, 'icon-512.png');

// ── Share pictures

const CARD = `
html{scrollbar-gutter:auto}
body{width:1200px;height:630px;overflow:hidden;display:grid;grid-template-columns:540px 1fr;background:var(--bg)}
.left{padding:64px 0 64px 68px;display:grid;grid-template-rows:auto 1fr;align-items:center}
.logo{display:flex;align-items:center;gap:14px;font-size:32px;font-weight:650;letter-spacing:-.02em}.logo svg{width:44px;height:44px}
h1{font-size:68px;line-height:1.06;letter-spacing:-.032em}h1.long{font-size:58px}
.right{padding:0 64px 0 72px;display:grid;align-content:center;gap:16px}
.row{display:grid;grid-template-columns:92px 1fr;gap:20px;align-items:end}.row svg{width:92px;height:92px}
.bub{justify-self:start;padding:20px 26px;border-radius:26px;font-size:28px;line-height:1.35;text-wrap:pretty}
.bot{background:var(--paper);box-shadow:var(--shadow);border-end-start-radius:8px}
.me{justify-self:end;background:var(--bot);color:#fff;border-end-end-radius:8px;font-weight:500}
.first{margin-inline-start:112px}`;
const card = ({ title, face, color, says, reply, asks }) => page(CARD, `<body data-color="${color}">
<div class="left" data-color="viridian"><div class="logo">${markSVG()}BotForm</div><h1 class="${title.length > 30 ? 'long' : ''}">${esc(title)}</h1></div>
<div class="right" data-mood="happy"><div class="bub bot first">${esc(says)}</div><div class="bub me">${esc(reply)}</div><div class="row">${faceSVG(face)}<div class="bub bot">${esc(asks)}</div></div></div>`);

const CARDS = {
  home: { title: 'Forms that feel like a chat', face: 'pip', color: 'viridian', says: 'Hi! What should I call you?', reply: 'Meera', asks: 'Lovely to meet you, Meera. Will you be joining us?' },
  form: { title: 'A few quick questions', face: 'pip', color: 'viridian', says: 'Hi! Got a minute?', reply: 'Sure', asks: 'Great. One question at a time, then.' },
  email: { title: 'Get form answers by email', face: 'lou', color: 'sea', says: 'Where should the answers go?', reply: 'My inbox', asks: 'Done. You get one email each time someone finishes.' },
  webhook: { title: 'Send form answers to any app', face: 'fitz', color: 'cobalt', says: 'Where should the answers go?', reply: 'Notion, please', asks: 'Zapier, Make or n8n can take them there.' },
  sheets: { title: 'Send form answers to your Google Sheet', face: 'sage', color: 'moss', says: 'Where should the answers go?', reply: 'My own Sheet', asks: 'Good choice. One script to paste, and every answer is a row.' },
  typeform: { title: 'BotForm and Typeform, compared fairly', face: 'fitz', color: 'sea', says: 'Do you need payments or file uploads?', reply: 'No, just answers', asks: 'Then a free chat form might be all you need.' },
  'google-forms': { title: 'BotForm and Google Forms, compared fairly', face: 'lou', color: 'cobalt', says: 'Same Sheet at the end?', reply: 'Yes please', asks: 'Then you only have to pick how people answer.' },
};
mkdirSync(join(STATIC, 'og'), { recursive: true });
for (const [name, data] of Object.entries(CARDS)) draw(card(data), 1200, 630, `og/${name}.png`);

const REPLIES = { text: 'Meera', yesno: 'Yes', rating: '5', nps: '4', email: 'meera@example.com' };
for (const file of readdirSync('src/templates')) {
  const t = JSON.parse(read(`src/templates/${file}`));
  const [one, two] = t.form.qs;
  const reply = one.key === 'Summary' ? one.hint : REPLIES[one.type];
  const asks = two.text.split('\n\n').at(-1).replace(/\{[^}|]*\|?[^}]*\}/g, reply);
  draw(card({ title: t.name, face: t.form.bot.face, color: t.form.bot.color, says: one.text.split('\n\n').at(-1), reply, asks }), 1200, 630, `og/t-${t.slug}.png`);
}

rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
