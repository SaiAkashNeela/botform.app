// The builder's Share tab: where answers go, then the link, QR code and embeds. Loaded when the tab opens.
import { h } from './chat.js';
import { COMFORTABLE_LENGTH, decode, encode } from './codec.js';
import { copyFrom } from './copy.js';
import { sampleAnswers } from './draft.js';
import { allLinks, confirm, forgetProof, humanCheck, linkFor, proofFor, rememberHook, sendCode, shorten, unshorten } from './links.js';
import { checkAddress } from './mailcheck.js';
import { checkDestination, hookRoute, isSheet, normalize, plainEmail, problems } from './schema.js';
import { buildScript } from './script.js';
import { send } from './send.js';

const PLACES = [
  ['email', 'Email me', 'An email for each answer, straight to your inbox.'],
  ['webhook', 'Webhook — Google Sheets, Zapier, Make, n8n…', 'Send each answer to your Google Sheet or any app that takes a webhook: Notion, Airtable, HubSpot, Excel and 7,000+ more.'],
];
const TEST_FAILED = {
  stopped: 'You’ve stopped these emails. Press Verify again to turn them back on, or use the stop link at the bottom of one of this form’s emails.',
  owner: 'Your address isn’t accepting our email. Use another one.',
  sig: 'This address needs verifying again.',
};
const out = (href, label) => h('a', { href, target: '_blank', rel: 'noopener' }, label);
const attr = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const count = (n) => n.toLocaleString('en-GB');

/** `get()` returns { form, notify, kept }; the other hooks write back to the draft. */
export function createShare(root, { get, setTo, setNotify, goTo }) {
  let drawn = null; // The destination the panel was drawn for.
  let template = '';
  let turn = 0;
  let shown = ''; // What the link section was last drawn for.
  let isPrivate = false;
  let trouble = ''; // Why the last try at a short link failed.
  let olderOpen = false;
  let codeFor = ''; // The address a code is on its way to.

  const panel = h('div', { class: 'panel' });
  const radios = h('div', { class: 'places', role: 'radiogroup', 'aria-labelledby': 'where' }, ...PLACES.map(([type, name, about]) => h('label', { class: 'place' },
    h('input', { type: 'radio', name: 'place', value: type, onchange: () => { choose(type, get().kept[type] ?? ''); drawPanel(); refresh(); } }),
    h('span', {}, h('b', {}, name), h('small', {}, about)))));
  const result = h('div', { class: 'result' });
  root.replaceChildren(h('h2', { id: 'where' }, 'Where should answers go?'), radios, panel, h('h2', {}, 'Share it'), result);

  // ── Destination

  /** An address confirmed in this browser before comes with its proof. */
  function choose(type, value) {
    const sig = type === 'email' ? proofFor(value) : '';
    setTo({ type, value, ...(sig ? { sig } : {}) });
  }

  function address(type, label, { note, ...props }, changed = () => {}) {
    const why = h('p', { class: 'bad', id: 'why', role: 'alert', hidden: true });
    const input = h('input', { id: 'address', class: 'in-field', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'why', ...props });
    input.value = get().form.to.value;
    const tell = (reason) => {
      why.textContent = reason;
      why.hidden = !reason;
      input.toggleAttribute('aria-invalid', Boolean(reason));
    };
    const judge = (strict) => {
      const { ok, why: reason } = checkDestination(type, input.value);
      tell(!ok && strict ? reason : '');
    };
    input.addEventListener('input', (e) => {
      drawn = { type, value: input.value };
      setTo({ type, value: input.value });
      judge(e.inputType?.startsWith('insertFromPaste') || !why.hidden);
      changed(input.value);
      // The last test was of the last address.
      panel.querySelector('.tester .said')?.replaceChildren();
      refresh();
    });
    input.addEventListener('change', () => {
      const { ok, value } = checkDestination(type, input.value);
      if (!ok) judge(true);
      else if (type === 'webhook' && value) rememberHook(value);
    });
    judge(true);
    return Object.assign(h('div', { class: 'f' }, h('label', { for: 'address' }, label), input, note ? h('small', {}, note) : null, why), { tell });
  }

  /** Sends made-up answers to the real destination, then says where to look. */
  function tester(arrived, checkAt) {
    const said = h('p', { class: 'said', 'aria-live': 'polite' });
    const button = h('button', { type: 'button', class: 'btn', id: 'test', onclick: async () => {
      // Read back from its own link, because that's the form people answer.
      const payload = await encode(normalize(get().form));
      const form = await decode(payload);
      button.disabled = true;
      said.className = 'said';
      said.textContent = 'Sending…';
      const { status, unsure, note, detail, code } = await send(form, sampleAnswers(form), { id: `test-${crypto.randomUUID()}`, source: { payload } });
      button.disabled = form.to.type === 'none';
      said.classList.add(status === 'sent' ? 'good' : 'wrong');
      // The notes from send() talk to someone filling in the form. This is its owner.
      const refused = form.to.type === 'webhook' ? 'That address couldn’t be reached, or it said no. Check that it’s right and switched on, then try again.' : TEST_FAILED[code] ?? 'The test email couldn’t be sent. Try again in a while.';
      said.textContent = status === 'sent' ? arrived : unsure ? checkAt : navigator.onLine ? refused : note;
      if (status !== 'sent' && detail) said.append(h('small', {}, `Reply: ${detail}`));
    } }, 'Send a test answer');
    return h('div', { class: 'tester' }, button, said);
  }

  /** Email: type an address, type the code we send there, done. `opening` is something to say first. */
  function verifier(opening = '') {
    const { value, sig } = get().form.to;
    const said = h('p', { class: `said${opening ? ' wrong' : ''}`, 'aria-live': 'polite' }, opening);
    const say = (text, wrong = false) => { said.className = `said${wrong ? ' wrong' : ''}`; said.textContent = text; };
    const again = (focus) => { drawPanel(); refresh(); panel.querySelector(focus)?.focus(); };
    const change = h('button', { type: 'button', class: 'plain', onclick: () => { codeFor = ''; setTo({ type: 'email', value: '' }); again('#address'); } }, 'Use another address');
    const intro = h('p', {}, 'We email you each answer from forms@mail.botform.app. Verify your address once.');

    if (sig) {
      // The way back for someone who stopped every BotForm email: only a new code undoes that.
      const anew = h('button', { type: 'button', class: 'plain', onclick: () => { forgetProof(value); setTo({ type: 'email', value }); again('#address'); } }, 'Verify again');
      return [h('p', { class: 'verified' }, h('span', {}, 'Answers go to ', h('b', {}, value)), change, anew),
        tester('Sent. It should reach your inbox in a minute. Check spam if it doesn’t.', 'It may have been sent. Look in your inbox before you try again.'), said];
    }

    const human = h('div', { class: 'human' });
    const post = async (email, button) => {
      button.disabled = true;
      say('Checking that you’re a person…');
      try {
        const token = await humanCheck(human, root.dataset.sitekey);
        say('Sending your code…');
        await sendCode(email, token);
        codeFor = email;
        if (get().form.to.value === email && drawn.type === 'email') again('#code');
      } catch (error) {
        say(error.message, true);
      }
      button.disabled = false;
    };

    if (codeFor && codeFor === value) {
      const code = h('input', { id: 'code', class: 'in-field', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '7', placeholder: '123456' });
      const go = h('button', { class: 'btn primary' }, 'Verify');
      const form = h('form', { class: 'f', novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        const digits = code.value.replace(/\D/g, '');
        if (go.disabled) return;
        if (digits.length !== 6) { say('The code has six digits.', true); return; }
        go.disabled = true;
        say('Checking…');
        try {
          const proof = await confirm(value, digits);
          codeFor = '';
          if (get().form.to.value !== value || drawn.type !== 'email') return;
          setTo({ type: 'email', value, sig: proof });
          again('#test');
        } catch (error) {
          say(error.message, true);
          go.disabled = false;
          code.select();
        }
      } }, h('label', { for: 'code' }, 'The six-digit code'), h('div', { class: 'inline' }, code, go));
      code.addEventListener('input', () => { if (code.value.replace(/\D/g, '').length === 6) form.requestSubmit(); });
      const resend = h('button', { type: 'button', class: 'plain', onclick: () => post(value, resend) }, 'Send another code');
      return [h('p', {}, 'We sent a code to ', h('b', {}, value), '. It can take a minute.'), form, human, said, h('div', { class: 'linkacts' }, resend, change)];
    }

    let typing;
    // Asked once typing pauses, so a throwaway or misspelt address is caught before any code goes out.
    const field = address('email', 'Your email address', { type: 'email', inputmode: 'email', autocomplete: 'email', placeholder: 'you@example.com' }, (typed) => {
      clearTimeout(typing);
      if (!checkDestination('email', typed).ok) return;
      typing = setTimeout(async () => {
        const why = await checkAddress(typed);
        if (why && input.value === typed) field.tell(why);
      }, 600);
    });
    const input = field.querySelector('input');
    const go = h('button', { class: 'btn primary' }, 'Send code');
    const row = h('div', { class: 'inline' });
    input.replaceWith(row);
    row.append(input, go);
    const form = h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      const { ok, value: email, why } = checkDestination('email', input.value);
      if (!ok) { field.tell(why || 'Type your email address first.'); input.focus(); return; }
      go.disabled = true;
      const bad = await checkAddress(email);
      go.disabled = false;
      if (input.value.trim() !== email) return;
      if (bad) { field.tell(bad); input.focus(); return; }
      const plain = plainEmail(email);
      choose('email', plain);
      if (get().form.to.sig) again('#test');
      else {
        drawn = { type: 'email', value: plain };
        post(plain, go);
      }
    } }, field);
    return [intro, form, human, said];
  }

  /** The script and where it goes. Closed until asked for, because most people come back with an address in hand. */
  function sheetSteps() {
    const code = h('pre', { tabindex: '0', 'aria-label': 'Script' });
    const fillIn = () => { code.textContent = template && buildScript(template, { title: get().form.title, notify: get().notify }); };
    const copy = h('button', { type: 'button', class: 'btn', disabled: !template, onclick: () => { fillIn(); copyFrom(copy, code.textContent); } }, 'Copy the script');
    const failed = h('p', { class: 'bad', hidden: true }, 'The script didn’t load. Check your connection and reload the page.');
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
    return h('details', { class: 'older' }, h('summary', {}, 'Connect a Google Sheet in four steps'), h('div', {},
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
        h('li', {}, h('b', {}, 'Paste its address here'), h('p', {}, 'Copy the Web app URL, which ends in ', h('strong', {}, '/exec'), ', into the box above. Then send a test.'))),
      h('p', { class: 'fine' }, out('/guides/google-sheets/', 'Full guide and fixes'))));
  }

  const PANELS = {
    email: verifier,
    webhook() {
      const badge = h('span', { class: 'badge', role: 'status' });
      const way = h('p', { class: 'fine' });
      const look = (value) => {
        const { ok, value: url } = checkDestination('webhook', value);
        badge.textContent = ok && isSheet(url) ? 'Google Sheet detected' : '';
        way.hidden = !ok;
        way.textContent = !ok ? '' : hookRoute(url) === 'relay'
          ? `${/\/webhook-test\//.test(url) ? 'This looks like n8n’s test address, which only works while n8n is listening. Swap it for the Production URL before you share. ' : ''}Answers pass through BotForm on the way. We don’t store them.`
          : 'Answers go from the person’s browser straight to this address. Anyone who digs it out of your form could post to it.';
      };
      const field = address('webhook', 'Webhook URL', { inputmode: 'url', placeholder: 'https://' }, look);
      field.querySelector('label').append(badge);
      look(get().form.to.value);
      return [
        field, way,
        tester('It arrived. Look for the made-up answers in your Sheet or app. You can delete them.', 'It was sent, but there was no receipt. Look in your Sheet or app. For a Sheet with no new row, open Deploy › Manage deployments and check that access is set to Anyone.'),
        sheetSteps(),
        h('p', { class: 'fine' }, 'Zapier, Make and n8n: ', out('/guides/webhook/', 'how to connect them')),
      ];
    },
    none: () => [],
  };

  function drawPanel(opening) {
    const { type, value, sig } = get().form.to;
    drawn = { type, value, sig };
    radios.querySelectorAll('input').forEach((r) => { r.checked = r.value === type; });
    panel.replaceChildren(...PANELS[type](opening));
  }

  // ── Link, QR code and embeds

  const embed = {
    inline: (link, form) => `<iframe src="${link}" title="${attr(form.title || 'Form')}" width="100%" height="600" style="border:0;border-radius:16px" loading="lazy"></iframe>`,
    bubble: (key, form) => `<script src="${location.origin}/widget.js" data-form="${key}" data-color="${form.bot.color}" data-label="${attr(form.title || 'Open the form')}" async></script>`,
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

  /** Deleting can't be undone, so it asks once more in the same spot. */
  function deleter(label, done) {
    const box = h('span', { class: 'deleter' });
    const start = () => {
      const ask = h('button', { type: 'button', class: 'plain danger', onclick: () => {
        const yes = h('button', { type: 'button', class: 'btn', onclick: async () => {
          yes.disabled = true;
          try {
            await unshorten(label);
            done();
          } catch (error) {
            start();
            box.append(h('span', { class: 'bad', role: 'alert' }, error.message));
          }
        } }, 'Delete it');
        box.replaceChildren(h('span', {}, 'The form stops opening for everyone.'), yes, h('button', { type: 'button', class: 'plain', onclick: () => { start(); box.firstChild.focus(); } }, 'Keep it'));
        yes.focus();
      } }, 'Delete short link');
      box.replaceChildren(ask);
    };
    start();
    return box;
  }

  function olderLinks(current) {
    const older = allLinks().filter((l) => l.id !== current);
    if (!older.length) return null;
    return h('details', { class: 'older', open: olderOpen, ontoggle: (e) => { olderOpen = e.currentTarget.open; } },
      h('summary', {}, `Other short links made here (${older.length})`),
      h('ul', {}, ...older.map((l) => h('li', {},
        h('span', {}, h('a', { href: `/f/${l.id}`, target: '_blank', rel: 'noopener' }, `/f/${l.id}`), h('small', {}, `${l.title || 'Untitled'}, ${new Date(l.made).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`)),
        deleter(l.label, redraw)))));
  }

  const redraw = () => { shown = ''; return refresh(); };

  /** Asks the Worker for a short link. When it can't have one, the long link is right there instead. */
  async function getLink(form, state, button) {
    button.disabled = true;
    button.textContent = 'Getting your link…';
    try {
      await shorten(form, state);
      trouble = '';
    } catch (error) {
      if (error.code === 'email') {
        // The proof is no longer good, so the address has to be confirmed again.
        forgetProof(form.to.value);
        setTo({ type: 'email', value: form.to.value });
        drawPanel(error.message);
        redraw();
        return;
      }
      trouble = error.message;
      isPrivate = true;
    }
    await redraw();
    result.querySelector('.linkrow .primary')?.focus();
  }

  async function refresh() {
    if (!root.offsetParent) return;
    const mine = turn += 1;
    const { form: raw } = get();
    if (!drawn || drawn.type !== raw.to.type || drawn.value !== raw.to.value || drawn.sig !== raw.to.sig) drawPanel();
    let form = normalize(raw);
    // An address nobody has confirmed gets no email, so until then the form has no destination.
    if (form.to.type === 'email' && !form.to.sig) form = { ...form, to: { type: 'none', value: '' } };
    const test = root.querySelector('#test');
    if (test) test.disabled = form.to.type === 'none';

    const found = problems(form);
    const stops = found.filter((p) => p.level === 'stop');
    if (stops.length) {
      shown = '';
      result.replaceChildren(h('p', {}, `${stops.length === 1 ? 'One thing' : `${stops.length} things`} left before there’s a link:`),
        h('ul', { class: 'todo' }, ...stops.slice(0, 6).map((p) => h('li', {}, h('span', {}, p.text), h('button', { type: 'button', class: 'btn', onclick: () => goTo(p.id) }, 'Fix')))));
      return;
    }
    const state = await encode(form);
    if (mine !== turn) return;
    const unset = form.to.type === 'none';
    const waiting = unset && raw.to.type !== 'none';
    const id = isPrivate ? '' : linkFor(form);
    const now = [state, waiting, isPrivate, id, trouble].join('|');
    if (now === shown) return;
    shown = now;

    const warning = unset && h('p', { class: 'warn' }, waiting
      ? `You haven’t finished ${raw.to.type === 'email' ? 'verifying your address' : 'connecting a destination'} above. Until you do, people can only copy their answers and send them to you.`
      : 'This form has no destination. People can only copy their answers and send them to you.');
    const swap = (label) => h('button', { type: 'button', class: 'plain', onclick: () => { isPrivate = !isPrivate; trouble = ''; redraw(); } }, label);

    if (!isPrivate && !id) {
      const changed = form.title && allLinks().some((l) => l.title === form.title);
      const button = h('button', { type: 'button', class: 'btn primary', onclick: () => getLink(form, state, button) }, changed ? 'Get new link' : 'Get link');
      result.replaceChildren(...[warning,
        h('div', { class: 'linkrow start' }, button, swap('Long link — not saved as a short link')),
        h('p', { class: 'fine' }, changed
          ? 'This form has changed since its last link. That link still works, with the old questions.'
          : 'We save the form, not the answers, so its link can be short. Delete it here whenever you like.'),
        olderLinks('')].filter(Boolean));
      return;
    }

    const link = id ? `${location.origin}/f/${id}` : `${location.origin}/f/#${state}`;
    const long = link.length > COMFORTABLE_LENGTH;
    const copy = h('button', { type: 'button', class: 'btn primary', onclick: () => copyFrom(copy, link) }, 'Copy link');
    const readout = h('input', { class: 'in-field link', type: 'text', readonly: true, value: link, 'aria-label': 'Form link', onfocus: (e) => e.currentTarget.select() });
    const phone = navigator.share && matchMedia('(pointer: coarse)').matches;
    const code = h('div', { class: 'qrbox' });
    result.replaceChildren(...[
      warning,
      trouble && h('p', { class: 'warn', role: 'alert' }, `${trouble} Here’s the long link instead.`),
      h('div', { class: 'linkrow' }, readout, copy, h('a', { class: 'btn', href: link, target: '_blank', rel: 'noopener' }, 'Open'),
        phone && h('button', { type: 'button', class: 'btn', onclick: () => navigator.share({ title: form.title || 'Form', url: link }).catch(() => {}) }, 'Send')),
      id ? h('p', { class: 'fine' }, 'If you change the form, get a new link: this one keeps the old questions.')
        : h('p', { class: long ? 'warn' : 'fine' }, `${count(link.length)} characters, because the whole form${form.to.type === 'email' ? ', including your email address,' : ''} is in the link.`,
          long ? ' Some apps cut links this long, so test it where you’ll post it.' : '', ' If you change the form, share the new link.'),
      h('div', { class: 'linkacts' }, swap(id ? 'Long link — not saved as a short link' : 'Use a short link'), id && deleter(allLinks().find((l) => l.id === id).label, redraw)),
      h('div', { class: 'ways' }, code, h('div', { class: 'snips' },
        snippet('In your page', 'The chat, inside your own site.', embed.inline(link, form)),
        snippet('Corner bubble', 'A button that opens the chat.', embed.bubble(id || state, form)))),
      olderLinks(id),
    ].filter(Boolean));
    drawQR(code, link, form);
  }

  return { refresh };
}
