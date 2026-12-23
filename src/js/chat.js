// The chat itself: a thin DOM layer over engine.js. Used by /f/, the home demo, the builder preview and template pages.
import { bubbles, check, display, formId, isAnswered, maxLength, pipe, progress, setAnswer, walk } from './engine.js';
import { faceSVG } from './faces.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const finger = matchMedia('(pointer: coarse)');

const EASE_OUT = 'cubic-bezier(.16, 1, .3, 1)';
const EASE_SPRING = 'cubic-bezier(.3, 1.25, .5, 1)';

const ICON = {
  send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5.5M5.8 11.4 12 5.2l6.2 6.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.2l-5.2 2.9L8 13.3l-4.4-4 5.9-.7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
};

/** Tiny element helper: h('p', { class: 'x', onclick }, 'text', child). */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'html') el.innerHTML = value;
    else if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** Bot text as DOM nodes. Web addresses become links; everything else stays plain text. */
function rich(text) {
  return text.split(/(https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]])/).map((part, i) => (i % 2
    ? h('a', { href: part, target: '_blank', rel: 'noopener noreferrer nofollow' }, part.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))
    : part));
}

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

/**
 * createChat(root, form, options) → { restart, show, form, answers }
 * options.send(form, answers)  async; resolves to { status, note? }. Without it the chat is a preview and sends nothing.
 * options.ending(form, answers) → { ask, action, done } overrides the closing lines (used by the home demo).
 * options.onanswer(q, value, bubble), options.ondone(answers), options.onreset()
 */
export function createChat(root, form, options = {}) {
  let answers = {};
  let blocks = []; // One per question reached: { id, texts, bots: [el], me: el | null }
  let editing = '';
  let run = 0; // Bumped whenever the script changes, so stale typing stops.
  let hurry = null;
  let instant = false;
  let engaged = Boolean(options.focus);
  let locked = false;
  let shown = form; // The builder shows part of a form: same questions, later start.
  let sample = {};
  let served = Boolean(root.querySelector('.bub')); // The page may arrive with the first line already in it.

  const mate = h('div', { class: 'mate', 'aria-hidden': 'true' });
  const flow = h('div', { class: 'flow' }, mate);
  const log = h('div', { class: 'log', role: 'log', 'aria-label': 'Conversation', tabindex: '0' }, flow);
  const count = h('span', { class: 'count' });
  const name = h('b', { dir: 'auto' });
  const bar = h('i');
  const top = h('header', { class: 'top' }, name, count, h('span', { class: 'bar', 'aria-hidden': 'true' }, bar));
  const dock = h('div', { class: 'dock' });
  root.classList.add('chat');
  root.replaceChildren(top, log, dock);

  // One input for every single-line question. Keeping the same element focused is what stops a phone's keyboard
  // from closing and reopening between two typed answers.
  const field = h('input', { class: 'field', type: 'text', dir: 'auto', enterkeyhint: 'send' });
  const area = h('textarea', { class: 'field', rows: '1', dir: 'auto', maxlength: '5000' });
  const trap = h('input', { class: 'trap', type: 'text', name: 'botform_leave_empty', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });

  const still = () => instant || calm.matches;
  const q = (id) => shown.qs.find((item) => item.id === id);
  const fill = (text) => pipe(form, { ...sample, ...answers }, text);
  const mood = (value) => { root.dataset.mood = value; };

  function dress() {
    root.dataset.color = form.bot.color;
    // Hebrew, Arabic and their neighbours: the whole room turns around, not only the words.
    root.dir = /^[^\p{L}]*[\u0590-\u08ff]/u.test(form.hello || form.qs[0]?.text || '') ? 'rtl' : 'ltr';
    name.textContent = form.bot.name;
    if (mate.dataset.face !== form.bot.face) {
      mate.dataset.face = form.bot.face;
      mate.innerHTML = faceSVG(form.bot.face);
    }
  }

  function tally() {
    const { done, total } = progress(shown, answers);
    const at = Math.min(done + 1, total);
    count.textContent = root.dataset.stage === 'done' ? 'Done' : total ? `${at} of ${total}` : '';
    bar.style.transform = `scaleX(${total ? done / total : 0})`;
  }

  // ── Scrolling and the bot, who walks down to sit beside its latest message.

  let pinned = true;
  log.addEventListener('scroll', () => { pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 60; }, { passive: true });
  const toEnd = (smooth) => log.scrollTo({ top: log.scrollHeight, behavior: smooth && !still() ? 'smooth' : 'auto' });
  new ResizeObserver(() => {
    if (pinned) toEnd(false);
    seat(false);
  }).observe(log);

  function seat(smooth = true) {
    const last = [...flow.querySelectorAll('.bub.bot')].at(-1);
    // It takes its first seat without a walk.
    mate.classList.toggle('still', !smooth || still() || !mate.classList.contains('seated'));
    if (!last) return;
    mate.classList.add('seated');
    mate.style.transform = `translateY(${last.offsetTop + last.offsetHeight - mate.offsetHeight}px)`;
  }

  // ── Bubbles

  function botBubble(text, before) {
    const el = h('div', { class: 'bub bot', dir: 'auto' }, ...rich(text));
    const typing = flow.querySelector('.typing');
    if (typing) {
      const { width, height } = typing.getBoundingClientRect();
      typing.replaceWith(el);
      if (!still()) {
        // The typing bubble grows into the message.
        const box = el.getBoundingClientRect();
        const rtl = getComputedStyle(root).direction === 'rtl';
        const side = `calc(100% - ${Math.min(width, box.width)}px)`;
        el.animate([
          { clipPath: `inset(0 ${rtl ? 0 : side} calc(100% - ${Math.min(height, box.height)}px) ${rtl ? side : 0} round 18px)` },
          { clipPath: 'inset(0 0 0 0 round 18px)' },
        ], { duration: 300, easing: EASE_OUT });
      }
    } else {
      flow.insertBefore(el, before ?? null);
      if (!still() && !served) el.animate([{ opacity: 0, transform: 'translateY(8px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: EASE_OUT });
    }
    return el;
  }

  function meBubble(question, value, from) {
    const text = display(question, value);
    const el = h('button', { type: 'button', class: `bub me${isAnswered(value) ? '' : ' skipped'}`, dir: 'auto', onclick: () => edit(question.id) });
    paint(el, question, value, text);
    flow.append(el);
    if (from && !still()) {
      // The answer leaves the place it was typed or tapped and lands in the conversation.
      const to = el.getBoundingClientRect();
      el.animate([
        { transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px)`, opacity: 0.7 },
        { transform: 'none', opacity: 1 },
      ], { duration: 380, easing: EASE_SPRING });
    }
    return el;
  }

  function paint(el, question, value, text = display(question, value)) {
    if (question.type === 'rating' && isAnswered(value) && question.max <= 7) {
      el.innerHTML = `<span class="stars">${Array.from({ length: question.max }, (_, i) => `<span${i < value ? ' class="on"' : ''}>${ICON.star}</span>`).join('')}</span>`;
    } else {
      el.textContent = text;
    }
    el.setAttribute('aria-label', `You answered: ${text}. Change this answer`);
    el.title = 'Tap to change';
  }

  /** Says lines one after another. Resolves false when something else took over meanwhile. */
  async function say(texts, block) {
    const mine = run;
    for (const text of texts) {
      // The first line is there at once: nobody should open a form to an empty room.
      if (!still() && flow.querySelector('.bub')) {
        const typing = h('div', { class: 'bub bot typing', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
        flow.append(typing);
        typing.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE_OUT });
        if (root.dataset.mood !== 'happy') mood('typing');
        seat();
        toEnd(true);
        // Quick until the first answer, so the question and its choices are there almost at once.
        const pause = Object.keys(answers).length ? Math.min(1000, 340 + text.length * 9) : 300;
        await Promise.race([wait(pause), new Promise((skip) => { hurry = skip; })]);
        hurry = null;
        if (mine !== run) return false;
      }
      block.bots.push(botBubble(text));
      served = false;
      if (root.dataset.mood === 'typing') mood('neutral');
      seat();
      toEnd(true);
    }
    if (mine !== run) return false;
    if (root.dataset.mood !== 'happy') mood('neutral');
    return true;
  }

  // Tapping the conversation or pressing a key gets impatient people straight to the question.
  log.addEventListener('click', () => hurry?.());

  // ── The dock: whatever input the current question needs.

  function setDock(...nodes) {
    const before = log.scrollTop;
    const typed = nodes.some((node) => node.contains?.(field)) && dock.contains(field);
    if (typed) {
      // Leave the focused field where it is and only change what surrounds it.
      const row = field.closest('.row');
      dock.querySelectorAll(':scope > :not(.row)').forEach((el) => el.remove());
      const next = nodes.find((node) => node.contains(field));
      nodes.slice(0, nodes.indexOf(next)).forEach((node) => row.before(node));
      nodes.slice(nodes.indexOf(next) + 1).forEach((node) => dock.append(node));
    } else {
      dock.replaceChildren(...nodes);
    }
    if (pinned) toEnd(false);
    const moved = log.scrollTop - before;
    if (!still()) {
      if (moved && blocks.length) flow.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 260, easing: EASE_OUT });
      if (!typed) dock.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE_OUT });
    }
  }

  const rest = () => { if (!dock.contains(field) && !dock.contains(area)) setDock(h('div', { class: 'row idle' })); };

  function focusOn(el) {
    // Opening a phone keyboard unasked hides half the chat, so touch users tap the field themselves.
    if (!engaged || !el || (finger.matches && el.matches('.field'))) return;
    el.focus({ preventScroll: true });
  }

  function complain(text) {
    mood('oops');
    let note = dock.querySelector('.oops');
    if (!note) {
      note = h('p', { class: 'oops', role: 'alert' });
      dock.prepend(note);
    }
    note.textContent = text;
    dock.querySelector('.field')?.setAttribute('aria-invalid', 'true');
    if (!still()) note.animate([{ transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
  }

  function hush() {
    if (root.dataset.mood === 'oops') mood('neutral');
    dock.querySelector('.oops')?.remove();
    field.removeAttribute('aria-invalid');
    area.removeAttribute('aria-invalid');
  }

  /** An address gets a second look, at whether it can receive email. The answer stays put until that's known. */
  async function verify(question, value, source) {
    const mine = run;
    locked = true;
    field.readOnly = true;
    const go = dock.querySelector('.go');
    go?.setAttribute('aria-busy', 'true');
    const why = await options.checkEmail(value).catch(() => '');
    field.readOnly = false;
    go?.removeAttribute('aria-busy');
    if (mine !== run) return;
    locked = false;
    if (why) complain(why);
    else accept(question, value, source.getBoundingClientRect());
  }

  /** Builds the input for a question. `value` is what it held before, when an answer is being changed. */
  function ask(question, value) {
    const label = fill(question.text);
    const give = (raw, source) => {
      engaged = true;
      if (locked) return;
      const result = check(question, raw);
      if (!result.ok) complain(result.say);
      else if (question.type === 'email' && result.value && options.checkEmail) verify(question, result.value, source);
      else accept(question, result.value, source.getBoundingClientRect());
    };
    const nodes = [];
    if (editing) {
      nodes.push(h('p', { class: 'changing' }, 'Changing your answer', h('button', { type: 'button', class: 'plain', onclick: stopEditing }, 'Keep it as it was')));
    }
    const skip = question.required ? null : h('button', { type: 'button', class: 'plain skip', onclick: (e) => { field.value = ''; give(question.type === 'multi' ? [] : '', e.currentTarget); } }, 'Skip');
    /** Short choices share two even columns. Longer ones wrap, or take a line each when the chat is narrow. */
    const choices = (list) => (list.length > 9 ? 'many' : list.every((o) => o.length <= 18) ? 'even' : 'free');
    const group = (kind, ...items) => h('div', { class: `chips ${kind}`, role: 'group', 'aria-label': label }, ...items);
    const chip = (text, more = {}) => h('button', { type: 'button', class: 'chip', dir: 'auto', onclick: (e) => give(text, e.currentTarget), ...more }, text);
    let first;

    const typed = (placeholder) => {
      const long = question.type === 'long';
      const input = long ? area : field;
      const fresh = !dock.contains(input);
      input.value = value ?? '';
      input.placeholder = question.hint || placeholder;
      input.setAttribute('aria-label', label);
      if (!long) {
        input.maxLength = maxLength(question.type) + 1;
        input.inputMode = { email: 'email', phone: 'tel', url: 'url', number: 'decimal' }[question.type] ?? 'text';
        input.autocomplete = { email: 'email', phone: 'tel', url: 'url' }[question.type] ?? (/^name$/i.test(question.key) ? 'name' : 'off');
        const plain = question.type === 'email' || question.type === 'url';
        input.autocapitalize = plain ? 'off' : 'sentences';
        input.spellcheck = question.type === 'text';
      }
      const submit = () => give(input.value, input);
      input.onkeydown = (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        // Long answers keep Enter for new lines; Ctrl or ⌘ with Enter sends.
        if (long && !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        submit();
      };
      input.oninput = () => {
        hush();
        if (long) grow();
      };
      first = input;
      if (!fresh) dock.querySelector('.go').onclick = submit;
      // Pressing the button must not take focus from the field, or the keyboard would drop.
      const go = h('button', { type: 'button', class: 'go', 'aria-label': 'Send answer', html: ICON.send, onpointerdown: (e) => e.preventDefault() });
      go.onclick = submit;
      return fresh ? h('div', { class: 'row' }, input, go) : input.closest('.row');
    };

    const other = () => {
      const row = typed('Type your answer');
      row.classList.add('sub');
      setDock(...nodes, row, ...(skip ? [skip] : []));
      first.value = '';
      engaged = true;
      first.focus({ preventScroll: true });
    };

    switch (question.type) {
      case 'choice':
        nodes.push(group(choices(question.options), ...question.options.map((o) => chip(o, { 'aria-pressed': value === undefined ? null : String(o === value) })), question.other ? h('button', { type: 'button', class: 'chip open', onclick: other }, 'Something else…') : null));
        break;
      case 'yesno':
        nodes.push(group('pair', chip('Yes'), chip('No')));
        break;
      case 'multi': {
        const picked = new Set(value ?? []);
        const done = h('button', { type: 'button', class: 'btn send' });
        const label2 = () => {
          done.textContent = picked.size ? `Send ${picked.size} picked` : 'Pick as many as you like';
          done.disabled = !picked.size;
        };
        const toggle = (o) => h('button', {
          type: 'button', class: 'chip tick', dir: 'auto', 'aria-pressed': String(picked.has(o)),
          onclick: (e) => {
            hush();
            if (!picked.delete(o)) picked.add(o);
            e.currentTarget.setAttribute('aria-pressed', String(picked.has(o)));
            label2();
          },
        }, o);
        const extras = [...picked].filter((v) => !question.options.includes(v));
        const list = group(choices([...question.options, ...extras]), ...[...question.options, ...extras].map(toggle));
        if (question.other) {
          const add = h('input', { class: 'chip add', type: 'text', placeholder: 'Something else…', 'aria-label': 'Add something else', dir: 'auto', maxlength: '120' });
          const commit = () => {
            const text = add.value.trim();
            if (!text) return;
            add.value = '';
            if (!picked.has(text)) {
              picked.add(text);
              add.before(toggle(text));
            }
            label2();
          };
          add.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) {
              e.preventDefault();
              commit();
            }
          });
          add.addEventListener('blur', commit);
          list.append(add);
        }
        done.addEventListener('click', () => give([...picked], done));
        label2();
        nodes.push(list, done);
        break;
      }
      case 'rating':
      case 'nps': {
        const from = question.type === 'nps' ? 0 : 1;
        const to = question.type === 'nps' ? 10 : question.max;
        const stars = question.type === 'rating' && to <= 7;
        const items = Array.from({ length: to - from + 1 }, (_, i) => {
          const n = from + i;
          return h('button', {
            type: 'button', class: stars ? 'star' : 'chip num', 'aria-label': `${n} out of ${to}`, 'aria-pressed': value === undefined ? null : String(value === n), html: stars ? ICON.star : String(n),
            onclick: (e) => {
              light(n);
              give(n, e.currentTarget);
            },
            onpointerenter: () => light(n),
            onfocus: (e) => { if (e.currentTarget.matches(':focus-visible')) light(n); },
          });
        });
        const light = (n) => { if (stars) items.forEach((el, i) => el.classList.toggle('on', i < n)); };
        const box = group(stars ? 'stars' : 'nums', ...items);
        box.dataset.n = String(items.length);
        box.addEventListener('pointerleave', () => light(value ?? 0));
        light(value ?? 0);
        nodes.push(box);
        if (question.low || question.high) nodes.push(h('p', { class: 'ends' }, h('span', { dir: 'auto' }, question.low ?? ''), h('span', { dir: 'auto' }, question.high ?? '')));
        break;
      }
      case 'date': {
        const input = h('input', { class: 'field date', type: 'date', 'aria-label': label, max: '9999-12-31', oninput: hush });
        input.value = value ?? '';
        const go = h('button', { type: 'button', class: 'go', 'aria-label': 'Send answer', html: ICON.send, onclick: () => give(input.value, input) });
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') give(input.value, input); });
        first = input;
        nodes.push(h('div', { class: 'row' }, input, go));
        break;
      }
      default: {
        const row = typed({ long: 'Take your time…', email: 'name@example.com', phone: 'Phone number', number: 'A number', url: 'example.com' }[question.type] ?? 'Type your answer');
        row.classList.remove('sub');
        nodes.push(row);
      }
    }
    if (skip) nodes.push(skip);
    if (question.type === 'choice' && question.other && value && !question.options.includes(value)) {
      other();
      field.value = value;
      return;
    }
    setDock(...nodes, trap);
    if (question.type === 'long') grow();
    focusOn(first ?? dock.querySelector('.chip, .star'));
  }

  function grow() {
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight + 2, 132)}px`;
    if (pinned) toEnd(false);
  }

  // ── Moving through the form

  async function accept(question, value, rect) {
    hush();
    const fresh = !editing;
    answers = setAnswer(shown, answers, question.id, value);
    if (fresh) {
      const block = blocks.find((b) => b.id === question.id);
      block.me = meBubble(question, value, rect);
      pinned = true;
      toEnd(true);
    } else {
      sendId = ''; // Changed answers are a new set. With the old id they'd be taken for a repeat and dropped.
      reconcile(question, value);
    }
    if (question.type !== 'long') area.value = '';
    field.value = '';
    options.onanswer?.(question, value, blocks.find((b) => b.id === question.id)?.me);
    tally();
    await proceed();
  }

  /** After a change further up: repaint what still holds, clear what no longer follows. */
  function reconcile(question, value) {
    editing = '';
    root.classList.remove('editing');
    const { path, at } = walk(shown, answers);
    const plan = at === 'end' ? [...path, 'end'] : path;
    const shared = blocks.findIndex((b, i) => b.id !== 'hello' && b.id !== plan[i - (blocks[0]?.id === 'hello' ? 1 : 0)]);
    if (shared !== -1) blocks.splice(shared).forEach((b) => [...b.bots, b.me].forEach((el) => el?.remove()));
    for (const block of blocks) {
      block.bots.forEach((el, i) => el.replaceChildren(...rich(bubbles(fill(block.text))[i] ?? '')));
      block.bots.filter((el) => !el.textContent).forEach((el) => el.remove());
      block.me?.classList.remove('current');
    }
    const mine = blocks.find((b) => b.id === question.id);
    paint(mine.me, question, value);
    mine.me.classList.toggle('skipped', !isAnswered(value));
    pinned = true;
    toEnd(true);
    if (!still()) mine.me.animate([{ transform: 'scale(.95)' }, { transform: 'none' }], { duration: 260, easing: EASE_SPRING });
    seat();
  }

  async function open(id, text) {
    let block = blocks.find((b) => b.id === id);
    if (block) return true;
    block = { id, text, bots: [], me: null };
    blocks.push(block);
    return say(bubbles(fill(text)), block);
  }

  /** Says everything between here and the next question, then asks it. */
  async function proceed() {
    const { path, at } = walk(shown, answers);
    const next = q(at);
    const typing = next && !['choice', 'multi', 'yesno', 'rating', 'nps', 'date'].includes(next.type);
    if (!typing || (next.type === 'long') !== dock.contains(area)) setDock(h('div', { class: 'row idle' }));
    else if (dock.contains(field)) field.placeholder = '';
    if (root.dataset.stage === 'ask') mood('happy');
    root.dataset.stage = 'talk';
    setTimeout(() => { if (root.dataset.mood === 'happy' && root.dataset.stage !== 'done') mood('neutral'); }, 900);
    // A change further up can alter the route. Answers that survive it come back at once instead of being asked again.
    const last = path.findLastIndex((id) => Object.hasOwn(answers, id));
    for (const [i, id] of path.entries()) {
      const known = blocks.some((b) => b.id === id);
      const was = instant;
      instant ||= i <= last;
      const said = await open(id, q(id).text || 'This question has no text yet.');
      if (said && !known && i <= last && Object.hasOwn(answers, id)) blocks.at(-1).me = meBubble(q(id), answers[id]);
      instant = was;
      if (!said) return;
    }
    if (at === 'end') {
      await finish();
      return;
    }
    root.dataset.stage = 'ask';
    tally();
    ask(next);
  }

  function edit(id) {
    if (locked || root.dataset.stage === 'done' || editing === id) return;
    run += 1;
    hurry?.();
    flow.querySelector('.typing')?.remove();
    // A message cut off halfway is said again from the start later on.
    const current = blocks.at(-1);
    if (current && !current.me && current.id !== walk(shown, answers).at) blocks.pop().bots.forEach((el) => el.remove());
    else if (current && current.bots.length < bubbles(fill(current.text)).length) blocks.pop().bots.forEach((el) => el.remove());
    engaged = true;
    editing = id;
    root.classList.add('editing');
    blocks.forEach((b) => b.me?.classList.toggle('current', b.id === id));
    mood('neutral');
    hush();
    pinned = false;
    setDock();
    ask(q(id), answers[id] ?? undefined);
    blocks.find((b) => b.id === id).me.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' });
  }

  function stopEditing() {
    editing = '';
    root.classList.remove('editing');
    blocks.forEach((b) => b.me?.classList.remove('current'));
    field.value = '';
    pinned = true;
    toEnd(true);
    setDock();
    proceed();
  }

  // ── The end

  const summaryNote = {
    sheet: 'Goes straight to the form owner’s Google Sheet.',
    direct: 'Goes straight to an app the form’s owner uses.',
    relay: 'BotForm passes these on to an app the form’s owner uses.',
    discord: 'Goes straight to the form owner’s Discord channel.',
    email: 'BotForm emails these to the form’s owner.',
  };

  async function finish() {
    const plan = options.ending?.(form, answers) ?? {};
    const { type, sig } = form.to;
    const handoff = type === 'email' && !sig; // Made before addresses were verified: the person sends it themselves.
    const preview = !options.send;
    const lead = plan.ask ?? (type === 'none' && !preview
      ? 'That’s everything.\n\nThis form isn’t connected to an inbox, so copy your answers and send them to whoever shared the link.'
      : 'That’s everything. Ready to send?');
    if (!await open('end', lead)) return;
    root.dataset.stage = 'ask';
    tally();
    count.textContent = 'All answered';
    if (plan.nodes) {
      setDock(...plan.nodes);
      mood('happy');
      options.ondone?.(answers);
      return;
    }
    if (type === 'none' && !preview) {
      setDock(h('div', { class: 'acts' }, copyButton('btn send')), h('p', { class: 'fine' }, 'Nothing has been sent anywhere.'));
      focusOn(dock.querySelector('button'));
      mood('happy');
      return;
    }
    const button = h('button', { type: 'button', class: 'btn send', onclick: deliver }, handoff && !preview ? 'Open my email' : 'Send answers');
    setDock(h('div', { class: 'acts' }, button), h('p', { class: 'fine' }, preview ? 'Preview: nothing is sent.' : `${handoff ? 'Opens your email app with the answers filled in. You press send there.' : summaryNote[options.route?.(form.to) ?? type]} Tap an answer to change it.`), trap);
    focusOn(button);
  }

  function copyButton(cls = 'btn') {
    return h('button', {
      type: 'button', class: cls,
      onclick: async (e) => {
        const el = e.currentTarget;
        const { answersText } = await import('./send.js');
        const { copyText } = await import('./copy.js');
        el.textContent = await copyText(answersText(form, answers)) ? 'Copied' : 'Couldn’t copy';
        setTimeout(() => { el.textContent = 'Copy my answers'; }, 1800);
      },
    }, 'Copy my answers');
  }

  let sendId = '';

  async function deliver() {
    const mine = run;
    engaged = true;
    locked = true;
    // The same id goes out on every retry, so the Sheet can tell a retry from a second answer.
    sendId ||= crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    setDock(h('p', { class: 'fine wait', role: 'status' }, options.send ? 'Sending…' : 'Pretending to send…'));
    mood('typing');
    const started = Date.now();
    const result = options.send
      ? await options.send(form, answers, { id: sendId, formId: formId(form), trap: trap.value }).catch(() => ({ status: 'failed' }))
      : { status: 'sent' };
    if (!still()) await wait(Math.max(0, 500 - (Date.now() - started)));
    if (mine !== run) return;

    if (result.status === 'failed') {
      locked = false;
      mood('oops');
      setDock(
        h('p', { class: 'oops', role: 'alert' }, result.note ?? 'That didn’t go through. Your answers are still here.'),
        h('div', { class: 'acts' }, ...(result.final
          ? [copyButton('btn send'), h('button', { type: 'button', class: 'btn', onclick: deliver }, 'Try again')]
          : [h('button', { type: 'button', class: 'btn send', onclick: deliver }, 'Try again'), copyButton()])),
      );
      return;
    }
    root.dataset.stage = 'done';
    blocks.forEach((b) => { if (b.me) b.me.disabled = true; });
    bar.style.transform = 'scaleX(1)';
    count.textContent = 'Done';
    mood('happy');
    setDock(h('div', { class: 'row idle' }));
    blocks = blocks.filter((b) => b.id !== 'bye');
    // An email isn't sent until the person sends it, so the form's own goodbye waits for that.
    const bye = result.status === 'handoff'
      ? `One last step: your email app should be open with everything filled in. Press send there.${form.bye ? `\n\n${form.bye}` : ''}`
      : form.bye || 'Thank you, {Name}. All sent.';
    if (!await open('bye', bye)) return;
    mood('happy');
    const acts = h('div', { class: 'acts' });
    if (form.redirect) {
      const { hostname } = new URL(form.redirect);
      acts.append(h('a', { class: 'btn send', href: form.redirect, target: '_top', rel: 'noopener nofollow' }, `Continue to ${hostname.replace(/^www\./, '')}`));
    }
    acts.append(copyButton());
    if (!options.send) acts.append(h('button', { type: 'button', class: 'btn', onclick: () => restart() }, 'Start again'));
    setDock(acts, result.note ? h('p', { class: 'fine' }, result.note) : trap);
    options.ondone?.(answers, result);
  }

  // ── Starting over

  function clear() {
    run += 1;
    hurry?.();
    answers = {};
    blocks = [];
    editing = '';
    locked = false;
    sendId = '';
    pinned = true;
    field.value = '';
    area.value = '';
    root.classList.remove('editing');
    mate.classList.remove('seated');
    root.dataset.stage = 'talk';
    flow.querySelectorAll('.bub').forEach((el) => el.remove());
    mood('neutral');
    dress();
    options.onreset?.();
  }

  async function restart() {
    clear();
    shown = form;
    sample = {};
    instant = false;
    setDock(h('div', { class: 'row idle' }));
    tally();
    if (form.hello && !await open('hello', form.hello)) return;
    await proceed();
  }

  /** Jumps to one step without any theatre, for the builder. Earlier answers are stood in for by samples. */
  async function show(next, id, stand = {}) {
    form = next;
    clear();
    engaged = false; // Whoever is writing the form keeps the cursor.
    instant = true;
    sample = stand;
    const i = form.qs.findIndex((item) => item.id === id);
    shown = i > 0 ? { ...form, qs: form.qs.slice(i) } : form;
    mate.classList.add('still');
    if (id === 'bye') {
      blocks.push({ id: 'bye', text: form.bye, bots: [], me: null });
      await say(bubbles(fill(form.bye || 'Thank you, {Name}. All sent.')), blocks[0]);
      root.dataset.stage = 'done';
      mood('happy');
      setDock(h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: () => restart() }, 'Play from the start')));
    } else {
      if (i < 1 && form.hello) await open('hello', form.hello);
      if (form.qs.length) await proceed();
      else setDock(h('div', { class: 'row idle' }));
    }
    seat(false);
    tally();
    instant = false;
  }

  dress();
  return {
    restart,
    show,
    set form(next) { form = next; dress(); },
    get form() { return form; },
    get answers() { return answers; },
  };
}
