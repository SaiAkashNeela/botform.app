# AGENTS.md

Instructions for coding agents. People should start with [README.md](README.md).

## Project

BotForm (botform.app) is a free form builder where the form runs as a chat. It has two parts:

- A static site: plain HTML, CSS and ES modules in `src/`, turned into `dist/` by `build.mjs`. No framework and no dependencies. Hosted on Cloudflare Pages.
- One Cloudflare Worker in `worker/`, on `botform.app/f/*` and `botform.app/api/*`: short links, email and webhooks. It imports shared code from `src/js/` and has one library, `@isan3/checkemail`.

## Commands

Run these from the repo root. Node 22 or later.

- Build: `node build.mjs` (deletes and rewrites `dist/`)
- Preview with production headers: `node scripts/serve.mjs` (port 4173, or pass one). Build first.
- All tests: `node --test`
- One file: `node --test test/engine.test.mjs`
- The Worker's library, once: `npm ci` in `worker/`. Without it, two tests are skipped.
- The Worker in Cloudflare's runtime: follow "Run it locally" under "The Worker" in README.md, then `node worker/checks/local.mjs`. Wait a minute between runs, or the rate limits answer first.
- Icons and share pictures, only after changing a bot or a title: `node tools/images.mjs` (needs Chromium; set `CHROMIUM` to its path if it isn’t `/snap/bin/chromium`)

There is no linter, type checker or CI. Before you hand over a change, `node build.mjs` and `node --test` must both pass.

## Where things are

- `src/js/schema.js`: what a valid form is, the limits, and where answers may be sent
- `src/js/codec.js`: the link format
- `src/js/engine.js`: the chat's rules, with no DOM. The Worker checks answers with the same code.
- `src/js/send.js`: delivery from the browser. `worker/src/email.js` (through the `SENDWIRE` service binding) and `worker/src/hook.js`: delivery from the Worker.
- `worker/src/app.js`: every Worker route
- `src/static/_headers`: security headers and the content security policy

## Rules

- Links people have shared must keep working. Never reorder or reuse the arrays in `src/js/codec.js`; a new format needs a new version. Keep the `sheet` and `discord` destinations working.
- Webhook JSON (`hookBody` in `src/js/send.js`) may gain fields. Never rename or remove one.
- Answers have no limit, by the owner's decision. Limits exist only on codes, guesses and link creation.
- Don't store or log answers, addresses or request bodies in the Worker. Log error codes only.
- `<title>` on a form's page never carries the form's title, because PilotFox records titles. `og:title` does.
- PilotFox stays on every page with all its features. If you change what a page shows or puts in its HTML, check that `src/pages/privacy.html` is still true.
- A host the browser posts to must be in both `DIRECT` in `src/js/schema.js` and `connect-src` in `src/static/_headers`.
- No new dependencies, frameworks or third-party scripts.
- Escape anything from a form before it goes into HTML, an email or the Apps Script.
- A change in behaviour needs a test, and a change to a limit, route, variable or command needs the README updated in the same commit.
- A claim about another product needs a row in `SOURCES.md`.

## Secrets

The Worker needs `TOKEN_SECRET` and `TURNSTILE_SECRET`. For local work, copy `worker/.dev.vars.example` to `.dev.vars` beside it, which git ignores. Never commit real values. Changing the live `TOKEN_SECRET` breaks email for every form already shared.

## Gotchas

- The build stops if a page title is over 60 characters or a description over 155.
- Shipped scripts lose their comments and indentation by regular expression. Don't start a line inside a template string with `//` or `/*`.
- Set `TURNSTILE_SITEKEY` only for local builds, and build again without it before deploying.
- Deploy the site before the Worker, and only when the owner asks. The Worker borrows the site's `/f/` and `/notice/` pages.
