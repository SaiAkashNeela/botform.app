// /f/: opens the form held in the link and runs it.
import { createChat, h } from './chat.js';
import { decode, stateFrom } from './codec.js';
import { faceSVG } from './faces.js';
import { hookRoute } from './schema.js';

const body = document.body;
const main = document.querySelector('main');
const stage = document.querySelector('#chat');
const framed = window.self !== window.top;
let unsent = false;

// A short link's page arrives with its form inside, as text that only this script needs. Taken off the page at once,
// so a recording of the visit doesn't hold the form's data, where a Sheet's address would be in it.
const { id, state: given } = body.dataset;
delete body.dataset.state;

body.classList.toggle('embed', framed);

// Phones shrink the visual viewport, not the page, when the keyboard opens. Follow it.
const view = window.visualViewport;
if (view) {
  const fit = () => {
    body.style.setProperty('--vh', `${view.height}px`);
    body.style.setProperty('--vt', `${view.offsetTop}px`);
    body.classList.toggle('typing', matchMedia('(pointer: coarse)').matches && window.innerHeight - view.height > 120);
  };
  view.addEventListener('resize', fit);
  view.addEventListener('scroll', fit);
}

function lost(message) {
  const empty = /no form/.test(message);
  stage.className = 'lost';
  stage.dataset.mood = 'oops';
  stage.innerHTML = faceSVG('pip');
  stage.append(
    h('h1', {}, empty ? 'There’s no form here' : 'This link got cut short'),
    h('p', {}, empty
      ? 'Form links carry the whole form after the # sign, and this one is empty.'
      : `${message} Some apps shorten long links. Ask for it again, or try the QR code.`),
    h('a', { class: 'btn', href: '/', target: framed ? '_blank' : null }, 'What is BotForm?'),
  );
}

async function start() {
  // A long link carries its form after the #.
  const state = given ?? stateFrom(location.href);
  const source = id ? { id } : { payload: state };
  let form;
  try {
    form = await decode(state);
  } catch (error) {
    lost(error.message);
    return;
  }
  body.dataset.color = form.bot.color;
  stage.replaceChildren();
  stage.className = '';
  unsent = false;
  const options = {
    focus: !framed && !matchMedia('(pointer: coarse)').matches,
    onanswer: () => { unsent = true; },
    ondone: () => {
      unsent = false;
      // Lets a page that embeds the form react. No answers are included.
      if (framed) window.parent.postMessage({ botform: 'done' }, '*');
    },
    route: ({ type, value }) => (type === 'webhook' ? hookRoute(value) : type),
    checkEmail: async (email) => (await import('./mailcheck.js')).checkAddress(email),
    send: async (current, answers, more) => {
      const { send } = await import('./send.js');
      // Opening the email app counts as leaving the page, and nobody should be asked whether they're sure.
      const open = (href) => { unsent = false; location.href = href; };
      const result = await send(current, answers, { ...more, open, source });
      if (result.status !== 'failed') unsent = false;
      return result;
    },
  };
  stage.before(h('h1', { class: 'sr', dir: 'auto' }, form.title || form.bot.name));
  createChat(stage, form, options).restart();
  // Fetched early so a shaky connection later on can only affect the answers themselves.
  import('./send.js').catch(() => {});
  if (form.qs.some((q) => q.type === 'email')) import('./mailcheck.js').catch(() => {});
}

// Leaving halfway loses the answers, because they are not stored anywhere.
window.addEventListener('beforeunload', (e) => { if (unsent && !framed) e.preventDefault(); });
if (framed) window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) window.parent.postMessage({ botform: 'close' }, '*'); });
window.addEventListener('hashchange', () => { location.reload(); });
main.hidden = false;
start();
