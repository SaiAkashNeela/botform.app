/* BotForm corner bubble. https://botform.app  MIT licence.
   <script src="https://botform.app/widget.js" data-form="LINK OR STATE" data-color="viridian" data-label="Ask us" data-position="right" async></script>
   Adds one button to the page. The form loads in a frame when someone opens it, and not before. */
(() => {
  const tag = document.currentScript;
  // A short link or its id, a private link, or only the part of one after the #.
  const given = (tag?.dataset.form ?? '').trim();
  const short = /^(?:.*\/f\/)?([A-Za-z0-9]{7})\/?$/.exec(given)?.[1];
  const state = given.split('#').pop();
  if (!short && !/^[01][\w-]{8,}$/.test(state)) {
    console.error('BotForm: data-form is missing or isn’t a form link.');
    return;
  }
  const COLORS = { viridian: '.53 .12 165', cobalt: '.52 .16 255', rose: '.56 .17 10', clay: '.55 .13 45', ochre: '.54 .11 75', moss: '.51 .1 130', sea: '.52 .1 215', graphite: '.4 .02 240' };
  const origin = new URL(tag.src).origin;
  const color = COLORS[tag.dataset.color] ?? COLORS.viridian;
  const side = tag.dataset.position === 'left' ? 'left' : 'right';
  const label = (tag.dataset.label || 'Open the form').slice(0, 60);

  function start() {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      :host { all: initial; position: fixed; ${side}: 16px; bottom: 16px; z-index: 2147483000; color-scheme: light; }
      button { display: flex; align-items: center; gap: 10px; box-sizing: border-box; max-width: min(300px, calc(100vw - 32px)); height: 52px; margin-${side === 'left' ? 'right' : 'left'}: auto; padding: 0 20px 0 14px; border: 0; border-radius: 16px; background: oklch(${color}); color: #fff; font: 600 16px/1.2 system-ui, sans-serif; cursor: pointer; box-shadow: 0 10px 28px -10px rgb(10 30 40 / .5); transition: transform 160ms cubic-bezier(.23, 1, .32, 1); }
      button:active { transform: scale(.97); }
      button:focus-visible { outline: 3px solid #14262d; outline-offset: 2px; box-shadow: 0 0 0 2px #fff; }
      svg { flex: none; width: 26px; height: 26px; }
      span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .open { padding: 0 13px; }
      .open span, .open .say, button:not(.open) .shut { display: none; }
      .panel { box-sizing: border-box; width: min(390px, calc(100vw - 32px)); height: min(620px, calc(100dvh - 100px)); margin-bottom: 12px; border-radius: 20px; overflow: hidden; background: #fff; box-shadow: 0 0 0 1px rgb(10 30 40 / .1), 0 24px 60px -20px rgb(10 30 40 / .45); transform-origin: ${side} bottom; }
      .panel[hidden] { display: none; }
      iframe { display: block; width: 100%; height: 100%; border: 0; }
      @media (prefers-reduced-motion: no-preference) {
        .panel { animation: in 240ms cubic-bezier(.23, 1, .32, 1); }
        @keyframes in { from { opacity: 0; transform: translateY(12px) scale(.97); } }
      }`);
    root.adoptedStyleSheets = [css];
    root.innerHTML = `<div class="panel" id="panel" role="dialog" hidden></div>
      <button type="button" aria-expanded="false" aria-controls="panel">
        <svg class="say" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v13H11l-5 4v-4H4z"/><path d="M8.500 9v1M15.500 9v1M9 13c1.800 1.200 4.200 1.200 6 0"/></svg>
        <svg class="shut" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        <span></span></button>`;
    const panel = root.querySelector('.panel');
    const button = root.querySelector('button');
    root.querySelector('span').textContent = label;
    panel.setAttribute('aria-label', label);
    let frame = null;

    function toggle(open = panel.hidden) {
      if (open && !frame) {
        frame = document.createElement('iframe');
        frame.title = label;
        frame.src = `${origin}/f/${short ?? `#${state}`}`;
        panel.append(frame);
      }
      panel.hidden = !open;
      button.classList.toggle('open', open);
      button.setAttribute('aria-expanded', String(open));
      if (open) {
        button.setAttribute('aria-label', 'Close the form');
        frame.focus();
      } else {
        button.removeAttribute('aria-label');
        button.focus();
      }
    }

    button.addEventListener('click', () => toggle());
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) toggle(false); });
    addEventListener('message', (e) => {
      if (e.origin !== origin || e.source !== frame?.contentWindow) return;
      if (e.data?.botform === 'close' && !panel.hidden) toggle(false);
      // The page can listen for this, to say thanks in its own way. It holds no answers.
      if (e.data?.botform === 'done') tag.dispatchEvent(new CustomEvent('botform:done', { bubbles: true }));
    });
    document.body.append(host);
  }

  if (document.body) start();
  else addEventListener('DOMContentLoaded', start);
})();
