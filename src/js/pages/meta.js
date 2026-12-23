import { build, extensions, FORMATS, warnings } from '../lib/meta-robots.js';
import { config } from '../lib/tint.js';
import { $, actions, fields, filePanel, store } from '../lib/ui.js';

const defaults = () => ({ bot: 'robots', on: [], none: false, snippet: '', image: '', video: '', until: '', training: '', grounding: '', scope: 'all', ext: 'pdf', folder: '', format: 'meta' });
const shape = { ...defaults(), on: [''] };
const example = () => ({ ...defaults(), on: ['noindex', 'nofollow'], scope: 'ext', ext: 'pdf, docx', format: 'cloudflare' });
const WHERE = {
  meta: 'In the <head> of each page it applies to.',
  header: 'In the HTTP response of the page or file. The only option for PDFs, images and other non-HTML files.',
  cloudflare: 'In a file named _headers in your build output folder. It does not apply to responses from Pages Functions.',
  netlify: 'In a file named _headers in your publish folder. It only covers files Netlify serves itself.',
  nginx: 'In the server block. An add_header inside a location drops the ones inherited from above.',
  apache: 'In the server config or .htaccess. Needs mod_headers.',
};

const st = store(shape, defaults);
const panel = filePanel($('[data-file]'), { tint: config });
const sync = fields(st, change);

function render() {
  const { state } = st;
  if (!FORMATS[state.format]) state.format = 'meta';
  $('#ext').hidden = state.scope !== 'ext';
  $('#folder').hidden = state.scope !== 'folder';
  $('#scope').hidden = ['meta', 'header'].includes(state.format);
  const issues = warnings(state, state.format);
  if (state.scope === 'ext' && !$('#scope').hidden && !extensions(state.ext).length) issues.push({ level: 'error', line: 0, msg: 'Add at least one file extension, like pdf.' });
  panel.show({ name: FORMATS[state.format].name, text: build(state, state.format), issues, ghost: build({ ...state, on: ['noindex'], bot: 'robots' }, state.format), type: state.format === 'meta' ? 'text/html' : 'text/plain' });
  $('[data-where]').textContent = WHERE[state.format];
  const tab = $('.fmt :checked').parentElement; // at 320px the strip scrolls: keep the chosen format in view
  tab.parentElement.scrollLeft = tab.offsetLeft + tab.offsetWidth / 2 - tab.parentElement.clientWidth / 2;
}
function change() { render(); st.save(); }
function paint() { sync(); render(); }
actions(st, { example, defaults: () => ({ ...defaults(), format: st.state.format }), paint });
paint();
