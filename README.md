# BotForm

Forms that write the small text files bots, crawlers and ad systems read, and check them against the published spec.

**Live:** <https://botform.app>

![The robots.txt generator: a form on the left, the finished file on the right](docs/screenshot.png)

<img src="docs/screenshot-phone.png" width="260" alt="The same tool on a phone, with the file docked at the bottom">

## Tools

| Page | What it does |
| --- | --- |
| [robots.txt generator](https://botform.app/robots-txt-generator/) | Rules per crawler, AI agents grouped by purpose |
| [robots.txt tester](https://botform.app/robots-txt-tester/) | Paste a file and a URL, see who is blocked and by which line |
| [AI crawlers](https://botform.app/ai-crawlers/) | 52 agents, each linked to its operator's own page |
| [llms.txt generator](https://botform.app/llms-txt-generator/) | Write or check a file in the llmstxt.org format |
| [security.txt generator](https://botform.app/security-txt-generator/) | Write or check an RFC 9116 file |
| [sitemap.xml generator](https://botform.app/sitemap-xml-generator/) | URLs in, valid XML out, split at the size limits |
| [ads.txt generator](https://botform.app/ads-txt-generator/) | ads.txt and app-ads.txt, write or check |
| [Meta robots generator](https://botform.app/meta-robots-generator/) | The same rules as a tag, a header, or host config |

## Privacy

- What you type is processed in your browser and never sent anywhere.
- Form state lives after the `#` in the address, which browsers do not send to servers. That is what makes links shareable, so anyone with the link can read it.
- No cookies, no local storage.
- PilotFox records anonymous page views, errors and web vitals, without cookies. Click, outbound-link, form, input and copy capture and session replay are off. The [privacy page](https://botform.app/privacy/) lists what that sends.

## How it works

1. `build.mjs` puts a shared header and footer around the pages in `src/pages/` and writes `dist/`. It uses Node built-ins only.
2. `src/js/lib/` holds one module per format, with plain `build` and `lint` style functions that never touch the DOM.
3. `src/js/pages/` connects each form to its module. The browser loads them as native ES modules, unbundled.
4. `data/ai-crawlers.json` feeds the crawler page, the generator and the tester.
5. CSS and JS go in a folder named after their content hash, so they can be cached for a year.

## Run it locally

Needs Node 22 or later. There is nothing to install.

```sh
node build.mjs && npx serve dist
# or
node build.mjs && python3 -m http.server -d dist
```

## Tests

```sh
node --test
```

They cover the parsers, builders and checkers, including the matching examples from RFC 9309 and Google's docs.

## Deploy

Cloudflare Pages: build command `node build.mjs`, output directory `dist`. Security and cache headers are in `src/static/_headers`.

## Structure

```
build.mjs          static build
data/              AI crawler list
src/pages/         one HTML file per page
src/js/lib/        formats, matching, shared UI helpers
src/js/pages/      one script per tool
src/css/site.css   the stylesheet
src/static/        headers, icons, fonts, robots.txt
test/              node:test suites
SOURCES.md         where each fact comes from, with dates
```

## Contributing

Corrections to crawler entries are the most useful thing you can send. Edit `data/ai-crawlers.json`, link the operator's own page in `docs`, update `verified`, run `node --test`, and open a pull request. For a change to a format rule, link the part of the spec it follows and add a test.

## Credits

Created and maintained by Sai Akash Neela — [github.com/SaiAkashNeela](https://github.com/SaiAkashNeela).

Fonts: Schibsted Grotesk and JetBrains Mono, both under the SIL Open Font License.

## License

[MIT](LICENSE)
