// Which address does what. Everything here is also described in the README.
import { confirmCode, sendAnswers, sendCode } from './email.js';
import { sendHook } from './hook.js';
import { no, Refusal } from './http.js';
import { createLink, deleteLink, ID } from './links.js';
import { formPage, noForm, passOn, stopPage } from './pages.js';

const POSTS = { '/api/links': createLink, '/api/verify': sendCode, '/api/confirm': confirmCode, '/api/send': sendAnswers, '/api/hook': sendHook };

/** Only BotForm's own pages may use the API. Embedded forms count: they run in a frame from this site. */
function isOurs(request, url) {
  const origin = request.headers.get('origin');
  return origin === url.origin && !['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site'));
}

async function api(request, env, url, tools) {
  const { pathname } = url;
  const { method } = request;
  if (pathname === '/api/stop') {
    return ['GET', 'HEAD', 'POST'].includes(method) ? stopPage(request, env) : no(405, 'method', 'That isn’t something this address does.');
  }
  const id = /^\/api\/links\/([^/]+)$/.exec(pathname)?.[1];
  const known = Object.hasOwn(POSTS, pathname) || (id && ID.test(id));
  if (!known) return no(404, 'path', 'There’s nothing at this address.');
  if (method !== (id ? 'DELETE' : 'POST')) return no(405, 'method', 'That isn’t something this address does.');
  if (!isOurs(request, url)) return no(403, 'origin', 'This only works from botform.app.');
  return id ? deleteLink(request, env, Date.now(), id) : POSTS[pathname](request, env, Date.now(), tools);
}

/** `tools` holds what only runs on Cloudflare, so the tests can bring their own. */
export async function handle(request, env, tools) {
  const url = new URL(request.url);
  const isApi = url.pathname.startsWith('/api/');
  try {
    if (isApi) return await api(request, env, url, tools);
    const [, id] = /^\/f\/([^/]+)\/?$/.exec(url.pathname) ?? [];
    if (!id || !['GET', 'HEAD'].includes(request.method)) return await passOn(request, env);
    return await (ID.test(id) ? formPage(request, env, id) : noForm(request, env));
  } catch (error) {
    if (error instanceof Refusal) return error.response;
    // The kind of error only. A message could quote what someone typed.
    console.log('unexpected', isApi ? url.pathname.split('/')[2] : 'page', error.name);
    return no(500, 'broken', 'Something went wrong on our side. Try again in a minute.');
  }
}
