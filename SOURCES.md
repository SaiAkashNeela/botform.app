# Sources

Every rule the tools apply comes from a primary source: the spec, or the operator's own page.
Anything that could not be confirmed that way was left out.

## robots.txt

| Facts | Source | Checked |
| --- | --- | --- |
| Syntax, group selection, longest match, Allow wins ties, `*` and `$`, percent-encoding, 500 KiB limit | <https://www.rfc-editor.org/rfc/rfc9309.html> | 2026-12-22 |
| Google: supported fields, group precedence, matching examples used as tests | <https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec> | 2026-12-22 |
| Disallow is not noindex | <https://developers.google.com/search/docs/crawling-indexing/robots/intro><br><https://developers.google.com/search/docs/crawling-indexing/block-indexing> | 2026-12-22 |
| Crawl-delay: who reads it | <https://www.bing.com/webmasters/help/how-to-create-a-robots-txt-file-cb7c31ec><br><https://yandex.com/support/webmaster/en/robot-workings/crawl-delay><br><https://support.apple.com/en-us/119829><br><https://developer.amazon.com/docs/amazonbot/amazonbot><br><https://commoncrawl.org/faq> | 2026-12-22 |
| Exceptions to the `*` group (Apple, Yandex) | <https://support.apple.com/en-us/119829><br><https://yandex.com/support/webmaster/en/robot-workings/check-yandex-robots> | 2026-12-22 |

## llms.txt

| Facts | Source | Checked |
| --- | --- | --- |
| Format, `Base URL`, section and link rules | <https://llmstxt.org/> | 2026-12-22 |
| v2.1 changes: `Optional` is an ordinary heading | <https://llmstxt.org/changes.md> | 2026-12-22 |

## security.txt

| Facts | Source | Checked |
| --- | --- | --- |
| Required and optional fields, location, expiry, signing | <https://www.rfc-editor.org/rfc/rfc9116.html> | 2026-12-22 |
| Registered fields, including `CSAF` | <https://www.iana.org/assignments/security-txt-fields/security-txt-fields.xhtml> | 2026-12-22 |
| `provider-metadata.json` | <https://docs.oasis-open.org/csaf/csaf/v2.0/os/csaf-v2.0-os.html> | 2026-12-22 |

## sitemap.xml

| Facts | Source | Checked |
| --- | --- | --- |
| Tags, 50,000 URL and 50 MB limits, index files, one host per file | <https://www.sitemaps.org/protocol.html> | 2026-12-22 |
| Google ignores `priority` and `changefreq` | <https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap> | 2026-12-22 |
| Splitting large sitemaps | <https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps> | 2026-12-22 |
| Date formats | <https://www.w3.org/TR/NOTE-datetime> | 2026-12-22 |

## ads.txt and app-ads.txt

| Facts | Source | Checked |
| --- | --- | --- |
| Records, variables, placeholder record, `OWNERDOMAIN`, `MANAGERDOMAIN` | <https://github.com/InteractiveAdvertisingBureau/Supply-Chain-Validation/blob/main/ads.txt%20v1.1.md><br><https://iabtechlab.com/ads-txt/> | 2026-12-22 |
| app-ads.txt | <https://github.com/InteractiveAdvertisingBureau/Supply-Chain-Validation/blob/main/app-ads.txt.md> | 2026-12-22 |

## Meta robots and X-Robots-Tag

| Facts | Source | Checked |
| --- | --- | --- |
| Google rules | <https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag> | 2026-12-22 |
| Bing rules and crawlers | <https://www.bing.com/webmasters/help/robots-meta-tags-and-attributes-that-bing-supports-5198d240><br><https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0> | 2026-12-22 |
| Microsoft AI preferences | <https://www.bing.com/webmasters/help/new-ai-pref-2t1cc16d><br><https://blogs.bing.com/search/2026/10/your-content-your-choice-clearer-preferences-for-training-and-grounding/> | 2026-12-22 |
| Cloudflare Pages `_headers` | <https://developers.cloudflare.com/pages/configuration/headers/> | 2026-12-22 |
| Netlify `_headers` | <https://docs.netlify.com/manage/routing/headers/> | 2026-12-22 |
| nginx `add_header` | <https://nginx.org/en/docs/http/ngx_http_headers_module.html> | 2026-12-22 |
| Apache `Header`, `FilesMatch` | <https://httpd.apache.org/docs/2.4/mod/mod_headers.html><br><https://httpd.apache.org/docs/2.4/mod/core.html#filesmatch> | 2026-12-22 |

## AI crawlers

Token, purpose, robots.txt behaviour and user-agent string for each entry in `data/ai-crawlers.json`.
Fields the page does not state are marked as not stated.

| Facts | Source | Checked |
| --- | --- | --- |
| Adobe: `AdobeAEMContentAI` | <https://developer.adobe.com/aem-content-ai/bot/> | 2026-12-22 |
| Ai2: `AI2Bot` | <https://allenai.org/crawler> | 2026-12-22 |
| Amazon: `Amazonbot`, `Amzn-SearchBot`, `Amzn-User` | <https://developer.amazon.com/docs/amazonbot/amazonbot> | 2026-12-22 |
| Amazon Web Services: `amazon-QBusiness` | <https://docs.aws.amazon.com/amazonq/latest/qbusiness-ug/stop-web-crawler.html> | 2026-12-22 |
| Amazon Web Services: `bedrockbot` | <https://docs.aws.amazon.com/bedrock/latest/userguide/webcrawl-data-source-connector.html> | 2026-12-22 |
| Anthropic: `Claude-Agent` | <https://support.claude.com/en/articles/18234133-how-do-anthropic-hosted-browsers-identify-themselves-when-they-browse-the-web-on-a-user-s-behalf> | 2026-12-22 |
| Anthropic: `Claude-SearchBot`, `Claude-User`, `ClaudeBot` | <https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler> | 2026-12-22 |
| Apple: `Applebot`, `Applebot-Extended` | <https://support.apple.com/en-us/119829> | 2026-12-22 |
| ByteDance: `Bytespider` | <https://zhanzhang.toutiao.com/docs/intro/26899> | 2026-12-22 |
| Cloudflare: `CloudflareBrowserRenderingCrawler` | <https://developers.cloudflare.com/browser-run/quick-actions/crawl-endpoint/> | 2026-12-22 |
| Common Crawl: `CCBot` | <https://commoncrawl.org/faq> | 2026-12-22 |
| Diffbot: `Diffbot`, `Diffbot-User` | <https://www.diffbot.com/docs/crawl/faq/robots-txt> | 2026-12-22 |
| DuckDuckGo: `DuckAssistBot` | <https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot> | 2026-12-22 |
| Exa: `ExaSearchBot`, `ExaUser`, `ExaUser-Images` | <https://exa.ai/docs/admin/crawlers> | 2026-12-22 |
| Firecrawl: `FirecrawlAgent` | <https://www.firecrawl.dev/bot> | 2026-12-22 |
| Google: `Google-Agent`, `Google-GeminiNotebook` | <https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers> | 2026-12-22 |
| Google: `Google-CloudVertexBot`, `GoogleOther` | <https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers> | 2026-12-22 |
| Google: `Google-Extended` | <https://developers.google.com/crawling/docs/google-extended> | 2026-12-22 |
| Hunter: `VelenPublicWebCrawler` | <https://velen.io/> | 2026-12-22 |
| Klaviyo: `KlaviyoAIBot` | <https://help.klaviyo.com/hc/en-us/articles/40496146232219> | 2026-12-22 |
| Linkup: `Linkup-User`, `LinkupBot` | <https://www.linkup.so/bot> | 2026-12-22 |
| Meta: `meta-externalagent`, `meta-externalfetcher`, `meta-webindexer` | <https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers> | 2026-12-22 |
| Mistral AI: `MistralAI-Index`, `MistralAI-Training`, `MistralAI-User` | <https://docs.mistral.ai/robots> | 2026-12-22 |
| NICT: `ICC-Crawler` | <https://ucri.nict.go.jp/en/icccrawler.html> | 2026-12-22 |
| OpenAI: `ChatGPT-User`, `GPTBot`, `OAI-AdsBot`, `OAI-SearchBot` | <https://developers.openai.com/api/docs/bots> | 2026-12-22 |
| Parallel Web Systems: `Shap-User`, `ShapBot` | <https://parallel.ai/parallel-web-systems-bots> | 2026-12-22 |
| Perplexity: `Perplexity-User`, `PerplexityBot` | <https://docs.perplexity.ai/docs/resources/perplexity-crawlers> | 2026-12-22 |
| SB Intuitions: `SBIntuitions-SearchBot`, `SBIntuitionsBot` | <https://www.sbintuitions.co.jp/bot/> | 2026-12-22 |
| Yandex: `YandexAdditional`, `YandexAdditionalBot` | <https://yandex.com/support/webmaster/en/robot-workings/check-yandex-robots> | 2026-12-22 |
| You.com: `YouBot` | <https://you.com/docs/youbot> | 2026-12-22 |

## What the PilotFox script sends

| Facts | Source | Checked |
| --- | --- | --- |
| Fields listed on the privacy page, read from the script itself | <https://pilotfox.app/api/s.js> | 2026-12-22 |
| What is switched on for this site: page views, errors and web vitals only | Site owner's PilotFox settings | 2026-12-23 |
