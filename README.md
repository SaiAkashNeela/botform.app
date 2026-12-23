# BotForm

A free form builder where the form is a short chat with a friendly bot, and the answers go to your email, your Google Sheet or any app that takes a webhook.

**Use it at [botform.app](https://botform.app).** No account, no paid plan and no limit on answers.

![The home page: a working chat, with an arrow down to the small spreadsheet it fills in](docs/home.png)

| Filling in a form | Trying it on the home page |
| --- | --- |
| <img src="docs/form-phone.png" width="300" alt="A wedding RSVP on a phone, asked one question at a time by a bot called Sage"> | <img src="docs/home-phone.png" width="300" alt="The home page on a phone, with the same chat and the row it fills in below"> |

## What it does

- **Builder with a live preview.** Twelve kinds of question plus plain messages, jumps based on an answer, and earlier answers repeated in later questions (`Nice to meet you, {Name}`).
- **Ten original bots in eight colours.** They blink, think and cheer, and hold still if you ask your device for less motion.
- **Two destinations.** *Email me*, or *Webhook*, which covers Google Sheets, Zapier, Make, n8n and anything else that takes JSON. With neither, people can copy their answers.
- **Four ways to share.** A link (short, or long with the whole form inside), a QR code (PNG or SVG), an inline frame, or a chat bubble in the corner of your site.
- **Fourteen templates**, all editable.
- **Works in any script**, including right-to-left ones, and with a keyboard or screen reader.

![The builder, with a question open for editing and the chat playing beside it](docs/build.png)

## Privacy

- **Short links** (`/f/abc1234`) store the form, not the answers, in Cloudflare KV until its maker deletes the link.
- **Long links** (`/f/#…`) hold the whole form after the `#`, and aren't saved as a short link. PilotFox drops the part after `#` from page addresses.
- **Google Sheet and Zapier answers** go from the respondent's browser to the form's owner.
- **Emailed answers, and other webhooks,** pass through the Worker in [`worker/`](worker), which doesn't store or log them. Email then goes through [sendwire](https://github.com/SaiAkashNeela/sendwire), which doesn't either. For email, Cloudflare keeps a delivery log (from, to, subject, status) for 31 days.
- A short link hides the owner's email address, and webhook addresses the Worker delivers to. Google Sheet and Zapier addresses can be found in the page. A long link shows everything in it.
- **Email addresses** typed by the owner or a respondent are checked with [checkemail.dev](https://checkemail.dev), which doesn't store or log them. sendwire checks the owner's address there again when it sends, and keeps the result for up to seven days under a hash of the address.
- Drafts stay in the builder's local storage until you press **Clear draft**. It also keeps short links with their delete keys, confirmed addresses and used webhook addresses, until you clear the site's data.
- BotForm sets no cookies. [PilotFox](https://pilotfox.app) runs on every page, forms included, with everything on: pages (without the part after `#`), clicks, outbound links, copying, form use, errors, page speed and session replays. Typed input is masked in replays, but text on the screen isn't, and that includes answers once they show as chat bubbles. Click events carry the button's text, so a tapped choice is recorded as it's tapped. It respects Global Privacy Control.
- The content security policy in [`src/static/_headers`](src/static/_headers) lists every host a page may contact.

The [privacy page](https://botform.app/privacy/) has the details.

## How it works

1. **Link.** `src/js/codec.js` turns a form into a compact array, deflates it and writes it as base64url. The first character says which format was used.
   For a short link the Worker keeps that same text under a 7-character id.
2. **Chat.** `/f/` decodes the link and runs it. On a short link the Worker has already put the form in the page, so there's no second request. `engine.js` decides what comes next and has no knowledge of the page; `chat.js` draws it.
3. **Delivery.** `send.js` posts the answers to Google or Zapier, or to the Worker for email and other webhooks. Each submission has an id, so a retry after a dropped connection doesn't add a second row or email. (`sheet` and `discord` destinations are older kinds. The builder no longer makes them, but links that use them still deliver.)
4. **Sheet.** The owner pastes [`src/apps-script/Code.gs`](src/apps-script/Code.gs) into their Sheet and deploys it as a web app. It takes a lock, matches answers to columns by name, adds missing columns, and stores anything that looks like a formula as text.

### What a webhook receives

```json
{
  "id": "0b9f6c1e-…",
  "form": { "title": "Party", "id": "abc1234" },
  "submitted_at": "2026-12-23T18:04:11.000Z",
  "answers": { "Name": "Ada", "Guests": 2, "Food": ["Vegan"] },
  "questions": [{ "key": "Name", "text": "What’s your name?", "type": "text" }]
}
```

`id` is the same on a retry. `form.id` is there for short links. `answers` holds the questions that were asked, with `""` for a skipped one; `questions` lists them all. Fields may be added, never renamed or removed. The [webhook guide](https://botform.app/guides/webhook/) has setup steps.

Google Sheets and Zapier get this straight from the browser, as `text/plain`, because neither answers the preflight that `application/json` causes. A Sheet also gets the older names (`formId`, `submittedAt`, `columns`) so scripts pasted before this format keep working. Every other address goes through `POST /api/hook`: Make doesn't document whether a page can read its reply, and n8n can be on any domain, which `/f/` would have to allow. `DIRECT` in `src/js/schema.js` and `connect-src` in `_headers` decide which is which.

### Checking email addresses

An address is refused if it's disposable or scores under 65 on [checkemail](https://github.com/SaiAkashNeela/checkemail). Its top score is 90. Disposable, invalid and mail-less addresses all score 0. A role address such as `hello@company.com` scores 80, and a plus address such as `you+forms@gmail.com` scores 65, so a stricter limit would turn away people who filter their mail that way.

The browser asks checkemail.dev, for the owner in the builder and for every email question in a chat. If there's no useful answer within 2.5 seconds, the address is let through, so nobody gets stuck. Before a code is sent, the Worker checks the owner's address again, with the same rule and the library built in, not the website.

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
| `GET /f/<id>` | The `/f/` page with the form inside and its name in the link preview. The page's own title stays general, because PilotFox records titles. An id that doesn't exist, or a single name that isn't 7 letters or digits, gets a 404 page. `/f/` itself and deeper paths pass through to the static site. |
| `POST /api/links` | Checks a form (16 KB at most), stores it, returns `{ id, deleteKey }`. Only a hash of the key is stored. |
| `DELETE /api/links/<id>` | Deletes it, given `{ deleteKey }`. |
| `POST /api/verify` | Checks Turnstile and the address, then emails a six-digit code. |
| `POST /api/confirm` | Trades a code that was asked for in the last half hour for a signature of the address, which is saved in the form. |
| `POST /api/send` | Checks the signature, the stop list and every answer, then sends the owner one email. |
| `POST /api/hook` | Checks every answer, then posts the JSON above to the form's webhook. Https only, also after a redirect, with 5 seconds and 64 KB at most. |
| `/api/stop` | A page that asks, and a POST that stops. Opening the link changes nothing, because mail scanners open every link. Mail apps' own unsubscribe buttons use the POST. |

**Nothing needs a database.** The code is an HMAC of the address and the quarter hour, and the proof of a verified address is an HMAC of the address. Changing `TOKEN_SECRET` therefore breaks email for every form already shared.

**Email goes through [sendwire](https://github.com/SaiAkashNeela/sendwire)**, a Worker in the same account, by the `SENDWIRE` service binding. It checks the recipient and hands the message to Cloudflare Email Service. It answers with an error code instead of throwing one, and `worker/src/email.js` decides what the person is told.

**Answers have no limit.** sendwire does have one, 60 emails a minute for each project unless its `PROJECTS` setting says otherwise, so raise `ratePerMin` for `botform` there. If sendwire or Cloudflare refuses an email, because Cloudflare's daily quota is used up for example, the person is told and offered **Copy my answers**.

What is limited is making codes and links, because otherwise anyone could have BotForm email strangers or fill its storage: 4 codes a minute and 10 a day per visitor, 5 codes a day per address, 5 guesses per address in 15 minutes and 20 in a day, and 10 short links a minute and 200 a day per visitor. Bursts use Workers rate limiting bindings, which are fast but approximate. Daily counts, guesses and "already sent" use small SQLite Durable Objects, one for each visitor, address or form, because KV can't count: two requests at once would read the same number.

Counters are labelled with keyed hashes, not addresses, and are swept within two days. `console.log` only prints error codes.

### Run it locally

You need [Wrangler](https://developers.cloudflare.com/workers/wrangler/), and `npm ci` in `worker/` for its one library. `worker/checks/sendwire.js` stands in for sendwire: email is written to files, not sent. The keys are Cloudflare's public test keys. `.dev.vars` is ignored by git.

```sh
TURNSTILE_SITEKEY=1x00000000000000000000AA node build.mjs
node scripts/serve.mjs 4287
# in another terminal, from worker/
cp .dev.vars.example .dev.vars
wrangler dev -c wrangler.jsonc -c checks/sendwire.jsonc --local --ip 127.0.0.1 --port 8797 \
  --local-upstream 127.0.0.1:8797 --upstream-protocol http \
  --var PAGES:http://127.0.0.1:4287 --var SITE:http://127.0.0.1:8797
# in a third
node worker/checks/local.mjs
```

If Wrangler says the compatibility date is too new for it, update it or add `--compatibility-date` with the date it names. Run the checks at most once a minute, or the rate limits answer first. Two of the checks look up real mail records, so they need the internet. Build again without `TURNSTILE_SITEKEY` before you deploy.

### Take a link down

`wrangler kv key delete --binding LINKS --remote <id>`, from `worker/`. It can take a minute to disappear everywhere.

## Deploy

**The site first.** The Worker borrows its `/f/` and `/notice/` pages. Any static host works. On Cloudflare Pages, set the build command to `node build.mjs` and the output directory to `dist`. On another host, carry over the rules in `src/static/_headers`: `/f/` must be allowed in frames, and `/f/` and `/build/` must be allowed to reach the hosts listed there.

**Then the Worker**, on Cloudflare, with the site's domain already attached. For your own copy, change the account, routes, KV ids and `SITE` in [`worker/wrangler.jsonc`](worker/wrangler.jsonc), `FROM` in `worker/src/email.js`, the address in `src/js/share.js`, `SITE`, `REPO`, `PILOTFOX` and the Turnstile key in `build.mjs`, and the sitemap address in `src/static/robots.txt`. `PILOTFOX` is this site's own analytics account, so don't leave it as it is.

1. Onboard the sending domain in Cloudflare Email Service and **turn off Email preview** for it. It's on by default and keeps whole messages for about seven days, which the privacy page says doesn't happen.
2. Deploy [sendwire](https://github.com/SaiAkashNeela/sendwire) to the same account. In its `PROJECTS`, give `botform` a high `ratePerMin` and only your sending domain in `senderDomains`.
3. From `worker/`, run `npm ci`, then `wrangler deploy`.
4. Set two secrets with `wrangler secret put`: `TOKEN_SECRET` (long and random) and `TURNSTILE_SECRET`. Until both are set, links and email answer with an error.
5. Open `/f/`, a new short link, and a made-up one, which should be a 404 page. Verify an address and send a test answer.

If `/f/` doesn't reach the static site, set the `PAGES` variable to the Pages project's own `pages.dev` address. To go back to a static site, remove the two routes: long links that use a Google Sheet or Zapier keep working. Short links, email and other webhooks stop.

## What's where

```
build.mjs          builds every page, the sitemap and llms.txt
src/pages/         one HTML file per page, with its title and description at the top. Change `updated` when you
                   change what a page or template says: it's the date in the sitemap
src/templates/     one JSON file per template
src/js/            browser code, plain ES modules
src/css/           tokens.css holds the colours, type and spacing
src/apps-script/   the script owners paste into their Sheet
worker/            the Worker: short links, email and webhooks
src/static/        copied as is: fonts, icons, headers, share pictures
scripts/serve.mjs  local preview
tools/images.mjs   draws the icons and share pictures
test/              node:test suites
```

## Tests

The tests cover the link format (including damaged links), the chat logic, the QR encoder, drafts, delivery and its failures, every template, the Apps Script, which runs against a stand-in for Google's services, and the Worker's rules: signatures, limits, answer checks, webhooks and escaping. The checks that use the checkemail library are skipped until you run `npm ci` in `worker/`. `worker/checks/local.mjs` checks the Worker in Cloudflare's own runtime.

## Contributing

Issues and pull requests are welcome. Coding agents: see [AGENTS.md](AGENTS.md). Please keep the site free of dependencies, add a test for behaviour you change, and record the source of any claim about another product in [SOURCES.md](SOURCES.md). Links people have already shared must keep working, so a change to the link format needs a new version, not an edit to the old one.

A new template is one JSON file in `src/templates/`. Copy an existing one; the build and tests check the rest.

## Credits

Created and maintained by Sai Akash Neela — [github.com/SaiAkashNeela](https://github.com/SaiAkashNeela).

Email checks are by [checkemail](https://github.com/SaiAkashNeela/checkemail), also by Sai.

Released under the [MIT licence](LICENSE). The fonts have their own licence; see [THIRD_PARTY.md](THIRD_PARTY.md). BotForm isn't connected to Google, Discord or Typeform.
