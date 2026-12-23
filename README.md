# BotForm

A free form builder where the form is a short chat with a friendly bot, and the answers land in your own Google Sheet or your inbox.

**Use it at [botform.app](https://botform.app).** No account. Sheet and Discord answers go straight to you; emailed ones pass through one small open-source Worker that doesn't keep them.

![The home page: a working chat, with an arrow down to the small spreadsheet it fills in](docs/home.png)

| Filling in a form | Trying it on the home page |
| --- | --- |
| <img src="docs/form-phone.png" width="300" alt="A wedding RSVP on a phone, asked one question at a time by a bot called Sage"> | <img src="docs/home-phone.png" width="300" alt="The home page on a phone, with the same chat and the row it fills in below"> |

## What it does

- **Builder with a live preview.** Twelve kinds of question plus plain messages, jumps based on an answer, and earlier answers repeated in later questions (`Nice to meet you, {Name}`).
- **Ten original bots in eight colours.** They blink, think and cheer, and hold still if you ask your device for less motion.
- **Four places for answers.** A Google Sheet, a Discord channel, your inbox, or a copy button.
- **Four ways to share.** A short link (or a private one that stores nothing), a QR code (PNG or SVG), an inline frame, or a chat bubble in the corner of your site.
- **Fourteen templates**, all editable.
- **Works in any script**, including right-to-left ones, and with a keyboard or screen reader.

![The builder, with a question open for editing and the chat playing beside it](docs/build.png)

## Privacy

- **Short links** (`/f/abc1234`) store the form, not the answers, in Cloudflare KV until its maker deletes the link.
- **Private links** (`/f/#…`) hold the whole form after the `#`. Browsers don't send that part to the website, and nothing is stored.
- **Sheet and Discord answers** go from the respondent's browser to the form's owner. BotForm never receives them.
- **Emailed answers** pass through the Worker in [`worker/`](worker), which sends them and doesn't store or log them. Cloudflare keeps a delivery log (from, to, subject, status) for 31 days.
- Anyone with a form link can find the script address or webhook URL it delivers to. A short link hides the owner's email address; a private link doesn't.
- Drafts stay in the builder's local storage until you press **Clear draft**.
- BotForm sets no cookies. The site uses [PilotFox](https://pilotfox.app) for page views, errors and page speed.
- The content security policy in [`src/static/_headers`](src/static/_headers) lists every host a page may contact.

The [privacy page](https://botform.app/privacy/) has the details.

## How it works

1. **Link.** `src/js/codec.js` turns a form into a compact array, deflates it and writes it as base64url. The first character says which format was used.
   For a short link the Worker keeps that same text under a 7-character id.
2. **Chat.** `/f/` decodes the link and runs it. On a short link the Worker has already put the form in the page, so there's no second request. `engine.js` decides what comes next and has no knowledge of the page; `chat.js` draws it.
3. **Delivery.** `send.js` posts the answers to Google, Discord or, for email, the Worker. Each submission has an id, so a retry after a dropped connection doesn't add a second row.
4. **Sheet.** The owner pastes [`src/apps-script/Code.gs`](src/apps-script/Code.gs) into their Sheet and deploys it as a web app. It takes a lock, matches answers to columns by name, adds missing columns, and stores anything that looks like a formula as text.

What it leaves out: file uploads, payments, a results dashboard, team accounts, and editing a form behind a link you've already shared. Spam protection is basic.

### Put a form on your site

The builder's **Share** tab writes this for you:

```html
<script src="https://botform.app/widget.js" data-form="abc1234" async></script>
```

`data-form` takes a short link's id or a whole form link. Optional attributes: `data-label`, `data-color` and `data-position`. The script tag fires a `botform:done` event when someone finishes; it carries no answers. If your site has a content security policy, allow `https://botform.app` in `script-src` and `frame-src`.

## Run it locally

You need Node 22 or later. There is nothing to install.

```sh
node build.mjs            # writes dist/
node scripts/serve.mjs    # serves dist/ with the same headers as production
node --test               # runs the tests
```

`node tools/images.mjs` redraws the icons and share pictures. It needs Chromium, and the results are committed, so you only need it after changing a bot or a title.

## The Worker

Everything is static except [`worker/`](worker), one Cloudflare Worker on two routes, `botform.app/f/*` and `botform.app/api/*`. It imports the link format and the answer rules from `src/js/`, so the two can't drift apart.

| Address | What it does |
| --- | --- |
| `GET /f/<id>` | The `/f/` page with the form inside and its name in the title and link preview. Anything else under `/f/` passes through to the static site. |
| `POST /api/links` | Checks a form (16 KB at most), stores it, returns `{ id, deleteKey }`. Only a hash of the key is stored. |
| `DELETE /api/links/<id>` | Deletes it, given `{ deleteKey }`. |
| `POST /api/verify` | Checks Turnstile, then emails a six-digit code. |
| `POST /api/confirm` | Trades the code for a signature of the address, which is saved in the form. |
| `POST /api/send` | Checks the signature, the stop list and every answer, then sends the owner one email. |
| `/api/stop` | A page that asks, and a POST that stops. Opening the link changes nothing, because mail scanners open every link. Mail apps' own unsubscribe buttons use the POST. |

**Nothing needs a database.** The code is an HMAC of the address and the quarter hour, and the proof of a verified address is an HMAC of the address. Changing `TOKEN_SECRET` therefore breaks email for every form already shared.

**Limits.** 100 emails a day per owner and `DAILY_CAP` (300) for all of BotForm, counted by UTC day, with codes held to a third of that. Over a limit, the form offers **Copy my answers**. Two kinds of counter do this:

- *Bursts* use Workers rate limiting bindings. They're fast and free of storage, but approximate and separate in each Cloudflare location, and only cover 10 or 60 seconds.
- *Daily caps, code guesses and "already sent"* use one SQLite Durable Object. They must be exact, and KV can't count: two requests at once would read the same number. One object is enough for 300 emails a day, and it's only reached after the burst limit.

Counters are labelled with keyed hashes, not addresses, and are swept within two days. `console.log` only prints error codes.

### Run it locally

You need [Wrangler](https://developers.cloudflare.com/workers/wrangler/). Email is written to files, not sent, and the keys below are Cloudflare's public test keys.

```sh
TURNSTILE_SITEKEY=1x00000000000000000000AA node build.mjs
node scripts/serve.mjs 4287
# in another terminal, from worker/
wrangler dev --local --ip 127.0.0.1 --port 8797 \
  --local-upstream 127.0.0.1:8797 --upstream-protocol http \
  --var PAGES:http://127.0.0.1:4287 --var SITE:http://127.0.0.1:8797 \
  --var TOKEN_SECRET:local-only --var TURNSTILE_SECRET:1x0000000000000000000000000000000AA
# in a third
node worker/checks/local.mjs
```

If Wrangler says the compatibility date is too new for it, update it or add `--compatibility-date` with the date it names. Run the checks at most once a minute, or the rate limits answer first. Build again without `TURNSTILE_SITEKEY` before you deploy.

### Take a link down

`wrangler kv key delete --binding LINKS --remote <id>`, from `worker/`. It can take a minute to disappear everywhere.

## Deploy

**The site first.** The Worker borrows its `/f/` and `/notice/` pages. Any static host works. On Cloudflare Pages, set the build command to `node build.mjs` and the output directory to `dist`. On another host, carry over the rules in `src/static/_headers`: `/f/` must be allowed in frames, and `/f/` and `/build/` must be allowed to reach Google and Discord.

**Then the Worker**, on Cloudflare, with the site's domain already attached. For your own copy, change the account, routes, KV ids, sender and `SITE` in [`worker/wrangler.jsonc`](worker/wrangler.jsonc), `FROM` in `worker/src/email.js`, the address in `src/js/share.js`, and the Turnstile key in `build.mjs`.

1. Onboard the sending domain in Cloudflare Email Service and **turn off Email preview** for it. It's on by default and keeps whole messages for about seven days, which the privacy page says doesn't happen.
2. From `worker/`, run `wrangler deploy`.
3. Set two secrets with `wrangler secret put`: `TOKEN_SECRET` (long and random) and `TURNSTILE_SECRET`. Until both are set, links and email answer with an error.
4. Open `/f/`, a new short link, and a made-up one, which should be a 404 page. Verify an address and send a test answer.

If `/f/` doesn't reach the static site, set the `PAGES` variable to the Pages project's own `pages.dev` address. To go back to a static site, remove the two routes: private links keep working, short links and email stop.

## What's where

```
build.mjs          builds every page, the sitemap and llms.txt
src/pages/         one HTML file per page, with its title and description at the top
src/templates/     one JSON file per template
src/js/            browser code, plain ES modules
src/css/           tokens.css holds the colours, type and spacing
src/apps-script/   the script owners paste into their Sheet
worker/            the Worker: short links and email
src/static/        copied as is: fonts, icons, headers, share pictures
scripts/serve.mjs  local preview
tools/images.mjs   draws the icons and share pictures
test/              node:test suites
```

## Tests

The tests cover the link format (including damaged links), the chat logic, the QR encoder, drafts, delivery and its failures, every template, the Apps Script, which runs against a stand-in for Google's services, and the Worker's rules: signatures, limits, answer checks and escaping. `worker/checks/local.mjs` checks the Worker in Cloudflare's own runtime.

## Contributing

Issues and pull requests are welcome. Please keep it free of dependencies, add a test for behaviour you change, and record the source of any claim about another product in [SOURCES.md](SOURCES.md). Links people have already shared must keep working, so a change to the link format needs a new version, not an edit to the old one.

A new template is one JSON file in `src/templates/`. Copy an existing one; the build and tests check the rest.

## Credits

Created and maintained by Sai Akash Neela — [github.com/SaiAkashNeela](https://github.com/SaiAkashNeela).

Released under the [MIT licence](LICENSE). The fonts have their own licence; see [THIRD_PARTY.md](THIRD_PARTY.md). BotForm isn't connected to Google, Discord or Typeform.
