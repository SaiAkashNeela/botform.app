// The builder's Share tab: where answers go, then the link, QR code and embeds. Loaded when the tab opens.
import { h } from './chat.js';
import { COMFORTABLE_LENGTH, encode } from './codec.js';
import { copyFrom } from './copy.js';
import { sampleAnswers } from './draft.js';
import { checkDestination, normalize, problems } from './schema.js';
import { buildScript } from './script.js';
import { send } from './send.js';

const PLACES = [
  ['sheet', 'Google Sheet', 'A new row for each answer. Best for most forms.'],
  ['discord', 'Discord', 'A message in a channel you run.'],
  ['email', 'Email', 'Opens the person’s own mail app, filled in.'],
  ['none', 'Nowhere yet', 'People copy their answers and send them to you.'],
];
const out = (href, label) => h('a', { href, target: '_blank', rel: 'noopener' }, label);
const attr = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const count = (n) => n.toLocaleString('en-GB');

/** `get()` returns { form, notify, kept }; the other hooks write back to the draft. */
export function createShare(root, { get, setTo, setNotify, goTo }) {
  let drawn = null; // The destination the panel was drawn for.
  let template = '';
  let turn = 0;
  let link = '';

  const panel = h('div', { class: 'panel' });
  const radios = h('div', { class: 'places', role: 'radiogroup', 'aria-labelledby': 'where' }, ...PLACES.map(([type, name, about]) => h('label', { class: 'place' },
    h('input', { type: 'radio', name: 'place', value: type, onchange: () => { setTo({ type, value: get().kept[type] ?? '' }); drawPanel(); refresh(); } }),
    h('span', {}, h('b', {}, name), h('small', {}, about)))));
  const result = h('div', { class: 'result' });
  root.replaceChildren(h('h2', { id: 'where' }, 'Where should answers go?'), radios, panel, h('h2', {}, 'Share it'), result);

  // ── Destination

  function address(type, label, { note, ...props }) {
    const why = h('p', { class: 'bad', id: 'why', role: 'alert', hidden: true });
    const input = h('input', { id: 'address', class: 'in-field', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'why', ...props });
    input.value = get().form.to.value;
    const judge = (strict) => {
      const { ok, why: reason } = checkDestination(type, input.value);
      const wrong = !ok && Boolean(reason) && strict;
      why.textContent = wrong ? reason : '';
      why.hidden = !wrong;
      input.toggleAttribute('aria-invalid', wrong);
    };
    input.addEventListener('input', (e) => {
      drawn = { type, value: input.value };
      setTo({ type, value: input.value });
      judge(e.inputType?.startsWith('insertFromPaste') || !why.hidden);
      refresh();
    });
    input.addEventListener('change', () => judge(true));
    judge(true);
    return h('div', { class: 'f' }, h('label', { for: 'address' }, label), input, note ? h('small', {}, note) : null, why);
  }

  /** Sends made-up answers to the real destination, then says where to look. */
  function tester(arrived, checkAt) {
    const said = h('p', { class: 'said', 'aria-live': 'polite' });
    const button = h('button', { type: 'button', class: 'btn', id: 'test', onclick: async () => {
      const form = normalize(get().form);
      button.disabled = true;
      said.className = 'said';
      said.textContent = 'Sending…';
      const { status, unsure, note, detail } = await send(form, sampleAnswers(form), { id: `test-${crypto.randomUUID()}` });
      button.disabled = form.to.type === 'none';
      said.classList.add(status === 'sent' ? 'good' : 'wrong');
      said.textContent = status === 'sent' ? arrived : unsure ? checkAt : note;
      if (status !== 'sent' && detail) said.append(h('small', {}, `Reply: ${detail}`));
    } }, 'Send a test answer');
    return h('div', { class: 'tester' }, button, said);
  }

  const PANELS = {
    sheet() {
      const code = h('pre', { tabindex: '0', 'aria-label': 'Script' });
      const fillIn = () => { code.textContent = template && buildScript(template, { title: get().form.title, notify: get().notify }); };
      const copy = h('button', { type: 'button', class: 'btn', disabled: !template, onclick: () => { fillIn(); copyFrom(copy, code.textContent); } }, 'Copy the script');
      const failed = h('p', { class: 'bad', hidden: true }, 'The script didn’t load. Check your connection and choose Google Sheet again.');
      const mail = h('input', { type: 'checkbox', onchange: () => { setNotify(mail.checked); fillIn(); } });
      mail.checked = get().notify;
      // Fetched ahead, because browsers only allow copying straight after a click.
      if (!template) {
        fetch(new URL('./data/script.txt', import.meta.url)).then((r) => (r.ok ? r.text() : Promise.reject(new Error()))).then((text) => {
          template = text;
          copy.disabled = false;
          fillIn();
        }).catch(() => { failed.hidden = false; });
      }
      fillIn();
      return [
        h('p', {}, 'You do this once per form. The script runs in your Google account, so answers go from the person’s browser to your Sheet and nowhere else.'),
        h('ol', { class: 'steps' },
          h('li', {}, h('b', {}, 'Copy your script'),
            h('label', { class: 'tick' }, mail, h('span', {}, 'Email me about each new answer')),
            copy, failed,
            h('details', { class: 'peek' }, h('summary', {}, 'Read it first'), code)),
          h('li', {}, h('b', {}, 'Paste it into a new Sheet'),
            h('p', {}, 'Open a ', out('https://sheets.new', 'new Google Sheet'), ', then ', h('strong', {}, 'Extensions › Apps Script'), '. Delete what’s there, paste, and save.')),
          h('li', {}, h('b', {}, 'Deploy it'),
            h('p', {}, h('strong', {}, 'Deploy › New deployment'), ', then choose ', h('strong', {}, 'Web app'), ' as the type. Execute as ', h('strong', {}, 'Me'), '. Who has access: ', h('strong', {}, 'Anyone'), '. Press Deploy and allow access.'),
            h('details', { class: 'peek' }, h('summary', {}, 'Google says the app isn’t verified'), h('p', {}, 'That’s expected: the app is the script you just pasted, and Google hasn’t reviewed it. Choose Advanced, then “Go to” your project. The people filling in your form never see this.'))),
          h('li', {}, h('b', {}, 'Connect it'),
            address('sheet', 'Web app URL', { inputmode: 'url', placeholder: 'https://script.google.com/macros/s/…/exec' }),
            tester('It arrived. Look for a row of made-up answers in your Sheet’s “Answers” tab. You can delete it.', 'It was sent, but Google didn’t confirm it. Look in your Sheet. If there’s no new row, open Deploy › Manage deployments and check that access is set to Anyone.'))),
        h('p', { class: 'fine' }, 'The script’s address is part of your form link. Someone who finds it could send rows, but can’t read your Sheet. ', out('/guides/google-sheets/', 'Full guide and fixes')),
      ];
    },
    discord: () => [
      h('p', { class: 'warn' }, h('b', {}, 'Use a channel made for this form. '), 'The webhook URL is inside your form link. Anyone who digs it out can post to the channel, or rename or delete the webhook.'),
      h('p', {}, 'In Discord, open Server Settings, then Integrations. Create a webhook, choose that channel, and copy the webhook’s URL.'),
      address('discord', 'Webhook URL', { inputmode: 'url', placeholder: 'https://discord.com/api/webhooks/…' }),
      tester('It arrived. Look for the made-up answers in your channel.', 'It was sent, but Discord didn’t confirm it. Look in your channel.'),
    ],
    email: () => [
      address('email', 'Your email address', { inputmode: 'email', placeholder: 'you@example.com', note: 'Your address is inside the form link, so people can see it.' }),
      h('p', { class: 'fine' }, 'The form can’t send email by itself. It opens the person’s mail app with their answers written out, and they press Send. If they don’t, you get nothing.'),
    ],
    none: () => [h('p', {}, 'At the end, people see a button that copies their answers. Fine for trying things out. For a real form, pick one of the others.')],
  };

  function drawPanel() {
    const { type, value } = get().form.to;
    drawn = { type, value };
    radios.querySelectorAll('input').forEach((r) => { r.checked = r.value === type; });
    panel.replaceChildren(...PANELS[type]());
  }

  // ── Link, QR code and embeds

  const embed = {
    inline: (state, form) => `<iframe src="${location.origin}/f/#${state}" title="${attr(form.title || 'Form')}" width="100%" height="600" style="border:0;border-radius:16px" loading="lazy"></iframe>`,
    bubble: (state, form) => `<script src="${location.origin}/widget.js" data-form="${state}" data-color="${form.bot.color}" data-label="${attr(form.title || 'Open the form')}" async></script>`,
  };

  function snippet(label, about, code) {
    const button = h('button', { type: 'button', class: 'btn', 'aria-label': `Copy the code: ${label}`, onclick: () => copyFrom(button, code) }, 'Copy code');
    return h('div', { class: 'snip' }, h('div', {}, h('b', {}, label), h('small', {}, about)), button, h('code', { tabindex: '0' }, code));
  }

  function save(blob, name) {
    const url = URL.createObjectURL(blob);
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function drawQR(box, text, form) {
    const name = `${form.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'form'}-qr`;
    try {
      const { qrCanvas, qrSVG } = await import('./qr.js');
      const svg = qrSVG(text);
      box.replaceChildren(...[h('div', { class: 'qr', role: 'img', 'aria-label': 'QR code for the form link', html: svg }), h('div', { class: 'acts' },
        h('button', { type: 'button', class: 'btn', onclick: () => {
          const canvas = h('canvas');
          qrCanvas(text, canvas);
          canvas.toBlob((blob) => save(blob, `${name}.png`));
        } }, 'PNG'),
        h('button', { type: 'button', class: 'btn', onclick: () => save(new Blob([svg], { type: 'image/svg+xml' }), `${name}.svg`) }, 'SVG')),
      text.length > 900 ? h('p', { class: 'fine' }, 'A long form makes a dense code. Print it large, and try it with your own phone first.') : null].filter(Boolean));
    } catch {
      box.replaceChildren(h('p', { class: 'fine' }, 'This form is too long for a QR code. Shorten a few questions, or share the link.'));
    }
  }

  async function refresh() {
    if (!root.offsetParent) return;
    const mine = turn += 1;
    const { form: raw } = get();
    if (!drawn || drawn.type !== raw.to.type || drawn.value !== raw.to.value) drawPanel();
    const form = normalize(raw);
    const test = root.querySelector('#test');
    if (test) test.disabled = form.to.type === 'none';

    const found = problems(form);
    const stops = found.filter((p) => p.level === 'stop');
    if (stops.length) {
      link = '';
      result.replaceChildren(h('p', {}, `${stops.length === 1 ? 'One thing' : `${stops.length} things`} left before there’s a link:`),
        h('ul', { class: 'todo' }, ...stops.slice(0, 6).map((p) => h('li', {}, h('span', {}, p.text), h('button', { type: 'button', class: 'btn', onclick: () => goTo(p.id) }, 'Fix')))));
      return;
    }
    const state = await encode(form);
    if (mine !== turn) return;
    const next = `${location.origin}/f/#${state}`;
    const unset = form.to.type === 'none';
    const waiting = unset && raw.to.type !== 'none';
    const warning = result.querySelector('.warn');
    if (next === link && Boolean(warning?.dataset.waiting) === waiting) return;
    link = next;

    const long = link.length > COMFORTABLE_LENGTH;
    const copy = h('button', { type: 'button', class: 'btn primary', onclick: () => copyFrom(copy, link) }, 'Copy link');
    const readout = h('input', { class: 'in-field link', type: 'text', readonly: true, value: link, 'aria-label': 'Form link', onfocus: (e) => e.currentTarget.select() });
    const phone = navigator.share && matchMedia('(pointer: coarse)').matches;
    const code = h('div', { class: 'qrbox' });
    result.replaceChildren(...[
      unset && h('p', { class: 'warn', 'data-waiting': waiting ? '1' : null }, waiting
        ? 'You haven’t finished connecting a destination above. This link works, but people can only copy their answers and send them to you.'
        : 'This form has no destination. People can only copy their answers and send them to you.'),
      h('div', { class: 'linkrow' }, readout, copy, h('a', { class: 'btn', href: link, target: '_blank', rel: 'noopener' }, 'Open'),
        phone && h('button', { type: 'button', class: 'btn', onclick: () => navigator.share({ title: form.title || 'Form', url: link }).catch(() => {}) }, 'Send')),
      h('p', { class: long ? 'warn' : 'fine' }, long
        ? `${count(link.length)} characters. Some apps cut links this long, so test it where you’ll post it, or use the QR code or an embed.`
        : `${count(link.length)} characters, because the whole form is in the link.`, ' If you change the form, share the new link: the old one keeps the old questions.'),
      h('div', { class: 'ways' }, code, h('div', { class: 'snips' },
        snippet('In your page', 'The chat, inside your own site.', embed.inline(state, form)),
        snippet('Corner bubble', 'A button that opens the chat.', embed.bubble(state, form)))),
    ].filter(Boolean));
    drawQR(code, link, form);
  }

  return { refresh };
}
