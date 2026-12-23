# BotForm

A free form builder where the form is a short chat with a friendly bot, and the answers land in your own Google Sheet.

**Use it at [botform.app](https://botform.app).** No account, no response limit from us, and no BotForm server that receives answers.

![The home page: a working chat, with an arrow down to the small spreadsheet it fills in](docs/home.png)

| Filling in a form | Trying it on the home page |
| --- | --- |
| <img src="docs/form-phone.png" width="300" alt="A wedding RSVP on a phone, asked one question at a time by a bot called Sage"> | <img src="docs/home-phone.png" width="300" alt="The home page on a phone, with the same chat and the row it fills in below"> |

## What it does

- **Builder with a live preview.** Twelve kinds of question plus plain messages, jumps based on an answer, and earlier answers repeated in later questions (`Nice to meet you, {Name}`).
- **Ten original bots in eight colours.** They blink, think and cheer, and hold still if you ask your device for less motion.
- **Four places for answers.** A Google Sheet, a Discord channel, an email the person sends themselves, or a copy button.
- **Four ways to share.** A link, a QR code (PNG or SVG), an inline frame, or a chat bubble in the corner of your site.
- **Fourteen templates**, all editable.
- **Works in any script**, including right-to-left ones, and with a keyboard or screen reader.

![The builder, with a question open for editing and the chat playing beside it](docs/build.png)

## Privacy

- The whole form is stored in its link, after the `#`. Browsers don't send that part to the website.
- Answers go from the respondent's browser to the form owner's Sheet, Discord webhook or email app. BotForm never receives them.
- Anyone with a form link can read what's in it, including the script address, webhook URL or email address it delivers to.
- Drafts stay in the builder's local storage until you press **Clear draft**.
- There are no cookies. The site uses [PilotFox](https://pilotfox.app) for page views, errors and page speed.
- The content security policy in [`src/static/_headers`](src/static/_headers) lists every host a page may contact.

## How it works

1. **Link.** `src/js/codec.js` turns a form into a compact array, deflates it and writes it as base64url. The first character says which format was used.
2. **Chat.** `/f/` decodes the link and runs it. `engine.js` decides what comes next and has no knowledge of the page; `chat.js` draws it.
3. **Delivery.** `send.js` posts the answers. Each submission has an id, so a retry after a dropped connection doesn't add a second row.
4. **Sheet.** The owner pastes [`src/apps-script/Code.gs`](src/apps-script/Code.gs) into their Sheet and deploys it as a web app. It takes a lock, matches answers to columns by name, adds missing columns, and stores anything that looks like a formula as text.

What it leaves out: file uploads, payments, a results dashboard, team accounts, and editing a form behind a link you've already shared. Spam protection is basic.

### Put a form on your site

The builder's **Share** tab writes this for you:

```html
<script src="https://botform.app/widget.js" data-form="YOUR_FORM_LINK" async></script>
```

Optional attributes: `data-label`, `data-color` and `data-position`. The script tag fires a `botform:done` event when someone finishes; it carries no answers. If your site has a content security policy, allow `https://botform.app` in `script-src` and `frame-src`.

## Run it locally

You need Node 22 or later. There is nothing to install.

```sh
node build.mjs            # writes dist/
node scripts/serve.mjs    # serves dist/ with the same headers as production
node --test               # runs the tests
```

`node tools/images.mjs` redraws the icons and share pictures. It needs Chromium, and the results are committed, so you only need it after changing a bot or a title.

## Deploy

Any static host works. On Cloudflare Pages, set the build command to `node build.mjs` and the output directory to `dist`. On another host, carry over the rules in `src/static/_headers`: `/f/` must be allowed in frames, and `/f/` and `/build/` must be allowed to reach Google and Discord.

## What's where

```
build.mjs          builds every page, the sitemap and llms.txt
src/pages/         one HTML file per page, with its title and description at the top
src/templates/     one JSON file per template
src/js/            browser code, plain ES modules
src/css/           tokens.css holds the colours, type and spacing
src/apps-script/   the script owners paste into their Sheet
src/static/        copied as is: fonts, icons, headers, share pictures
scripts/serve.mjs  local preview
tools/images.mjs   draws the icons and share pictures
test/              node:test suites
```

## Tests

The tests cover the link format (including damaged links), the chat logic, the QR encoder, drafts, delivery and its failures, every template, and the Apps Script, which runs against a stand-in for Google's services.

## Contributing

Issues and pull requests are welcome. Please keep it free of dependencies, add a test for behaviour you change, and record the source of any claim about another product in [SOURCES.md](SOURCES.md). Links people have already shared must keep working, so a change to the link format needs a new version, not an edit to the old one.

A new template is one JSON file in `src/templates/`. Copy an existing one; the build and tests check the rest.

## Credits

Created and maintained by Sai Akash Neela — [github.com/SaiAkashNeela](https://github.com/SaiAkashNeela).

Released under the [MIT licence](LICENSE). The fonts have their own licence; see [THIRD_PARTY.md](THIRD_PARTY.md). BotForm isn't connected to Google, Discord or Typeform.
