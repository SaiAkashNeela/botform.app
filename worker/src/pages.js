// Pages the Worker finishes before they reach the browser: a short link's form, and short notices in the site's own style.
import { encode } from '../../src/js/codec.js';
import { HIDDEN, HIDDEN_HOOK, hookRoute } from '../../src/js/schema.js';
import { readText } from './http.js';
import { findLink } from './links.js';
import { same, stopToken } from './tokens.js';

/** A static page from Pages. The address on a route reaches the site itself, not this Worker again. */
const page = (request, env, path) => fetch(new URL(path, env.PAGES || request.url), { headers: { accept: 'text/html' } });

/** Anything the Worker has no opinion on. */
export function passOn(request, env) {
  if (!env.PAGES) return fetch(request);
  const { pathname, search } = new URL(request.url);
  return fetch(new Request(new URL(pathname + search, env.PAGES), request));
}

// HTMLRewriter escapes quotes in attributes and leaves & alone.
const attr = (text) => text.replace(/&/g, '&amp;');
const set = (name, value) => ({ element: (el) => { el.setAttribute(name, attr(value)); } });
const fill = (text, html = false) => ({ element: (el) => { el.setInnerContent(text, { html }); } });
const drop = { element: (el) => { el.remove(); } };

function finish(request, response, status, headers = {}) {
  const out = new Response(request.method === 'HEAD' ? null : response.body, { status, headers: response.headers });
  // The page is no longer the file these described.
  for (const name of ['etag', 'last-modified', 'content-length', 'cf-cache-status', 'age']) out.headers.delete(name);
  out.headers.set('cache-control', 'no-store');
  out.headers.set('x-robots-tag', 'noindex');
  for (const [name, value] of Object.entries(headers)) out.headers.set(name, value);
  return out;
}

/** The notice page with its words swapped. `acts` is HTML and only ever built from constants and checked tokens. */
async function notice(request, env, status, { title, lede, acts, mood, framed }) {
  const shell = await page(request, env, '/notice/');
  if (!shell.ok) return new Response(`${title}\n\n${lede}`, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const html = new HTMLRewriter()
    .on('title', fill(`${title} | BotForm`)).on('#notice h1', fill(title)).on('#notice .lede', fill(lede))
    .on('#notice .acts', acts ? fill(acts, true) : drop).on('#notice .fc', set('data-mood', mood))
    .on('meta[property="og:title"]', set('content', title)).on('meta[name="description"], meta[property="og:description"]', set('content', lede))
    .transform(shell);
  let policy = (shell.headers.get('content-security-policy') ?? "default-src 'self'; form-action 'none'; frame-ancestors 'none'").replace("form-action 'none'", "form-action 'self'");
  // A form embedded in someone's site should say it's gone in there too. Nobody may frame the stop page.
  if (framed) policy = policy.replace("frame-ancestors 'none'", 'frame-ancestors *');
  return finish(request, html, status, { 'content-security-policy': policy, 'referrer-policy': 'no-referrer' });
}

const HOME = '<a class="btn primary" href="/" target="_top">Go to the home page</a>';

export const noForm = (request, env) => notice(request, env, 404, {
  title: 'This form isn’t here', mood: 'oops', acts: HOME, framed: true,
  lede: 'Its maker may have deleted it, or part of the link went missing. Ask whoever sent it for a new one.',
});

/** /f/<id>: the form page with the form already inside, and a preview that names it. */
export async function formPage(request, env, id) {
  const found = await findLink(env, id);
  if (!found) return noForm(request, env);
  const { form } = found;
  // Where the Worker does the sending, the address stays with the Worker. The page only needs to know which kind it is.
  const ours = form.to.type === 'email' ? HIDDEN : form.to.type === 'webhook' && hookRoute(form.to.value) === 'relay' ? HIDDEN_HOOK : null;
  const state = ours ? await encode({ ...form, to: ours }) : found.payload;
  const shell = await page(request, env, '/f/');
  if (!shell.ok) return finish(request, shell, 502);
  const title = form.title || `A chat with ${form.bot.name}`;
  const about = `${form.bot.name} has a few questions for you, one at a time.`;
  const html = new HTMLRewriter()
    .on('body', { element: (el) => { el.setAttribute('data-id', id); el.setAttribute('data-state', state); } })
    // The page's own title stays general, because analytics records it. Previews still name the form.
    .on('meta[name="description"]', set('content', about))
    .on('meta[property="og:title"]', set('content', title))
    .on('meta[property="og:description"]', set('content', about))
    .transform(shell);
  return finish(request, html, 200);
}

// ── /api/stop

const TOKEN = /^[\w-]{43}$/;

/**
 * A GET only asks. Mail scanners open every link in a message, and must not be able to stop anyone's email.
 * A POST does it: from the button here, or straight from a mail app's own unsubscribe button (RFC 8058).
 */
export async function stopPage(request, env) {
  const { searchParams } = new URL(request.url);
  // Our own buttons send the link's parts as form data, see tidy.js. Without JavaScript, or from a mail app, they're in the address.
  const ours = request.method === 'POST' && /urlencoded/.test(request.headers.get('content-type') ?? '');
  const sent = new URLSearchParams(ours ? await readText(request, 1000) : '');
  const [form, owner, token] = ['f', 'o', 't'].map((name) => searchParams.get(name) ?? sent.get(name) ?? '');
  const good = /^[\w-]{22}$/.test(form) && TOKEN.test(owner) && TOKEN.test(token) && same(token, await stopToken(env, owner, form));
  if (!good) {
    return notice(request, env, 400, {
      title: 'This link is incomplete', mood: 'oops', acts: HOME,
      lede: 'Open it again from the bottom of the email, or copy the whole address.',
    });
  }
  const action = `/api/stop?f=${form}&amp;o=${owner}&amp;t=${token}`;
  const button = (what, label, kind = '') => `<form method="post" action="${action}"><button class="btn${kind}" name="do" value="${what}">${label}</button></form>`;
  const one = `stop:${owner}:${form}`;
  const all = `stop:${owner}:all`;

  if (request.method !== 'POST') {
    const stopped = await Promise.all([env.STATE.get(one), env.STATE.get(all)]);
    if (stopped.some((value) => value !== null)) {
      return notice(request, env, 200, {
        title: 'These emails are stopped', mood: 'neutral', acts: button('undo', 'Turn them back on', ' primary'),
        lede: stopped[1] === null ? 'Answers to this form aren’t emailed to you.' : 'No BotForm form can email this address.',
      });
    }
    return notice(request, env, 200, {
      title: 'Stop emails from this form?', mood: 'neutral',
      lede: 'People can still open the form, but their answers won’t be emailed to you.',
      acts: button('form', 'Stop this form', ' primary') + button('all', 'Stop every BotForm email'),
    });
  }
  // Only our own buttons say which one. Anything else is a mail app's unsubscribe button, which means this form.
  const what = sent.get('do') ?? 'form';
  if (what === 'undo') {
    await Promise.all([env.STATE.delete(one), env.STATE.delete(all)]);
    return notice(request, env, 200, { title: 'Emails are back on', mood: 'happy', lede: 'New answers will be emailed to you again. It can take a minute.', acts: HOME });
  }
  await env.STATE.put(what === 'all' ? all : one, '1');
  return notice(request, env, 200, {
    title: what === 'all' ? 'No more BotForm emails' : 'Stopped', mood: 'happy',
    lede: what === 'all' ? 'No BotForm form can email this address now. It can take a minute. Verifying the address again turns emails back on.' : 'This form won’t email you again. It can take a minute.',
    acts: button('undo', 'Turn them back on'),
  });
}
