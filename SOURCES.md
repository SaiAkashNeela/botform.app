# Sources

Where the site's claims about other products come from, and the documents the code follows. Everything here was read on 23 December 2026. Claims that couldn't be confirmed on an official page were left off the site.

## Google Sheets and Apps Script

| Fact | Source | Checked |
| --- | --- | --- |
| Open the editor with Extensions > Apps Script; a script bound to a Sheet can be a web app | <https://developers.google.com/apps-script/guides/bound> | 2026-12-23 |
| Web apps need `doPost`; Deploy > New deployment > Web app; "Execute the app as me"; the `/dev` address is only for people who can edit the script | <https://developers.google.com/apps-script/guides/web> | 2026-12-23 |
| A web app can be open to people who aren't signed in (`ANYONE_ANONYMOUS`) | <https://developers.google.com/apps-script/manifest/web-app-api-executable> | 2026-12-23 |
| Deploy a new version without changing the address; Archive deployment | <https://developers.google.com/apps-script/concepts/deployments> | 2026-12-23 |
| Replies are redirected to `script.googleusercontent.com` | <https://developers.google.com/apps-script/guides/content> | 2026-12-23 |
| A personal account sees the unverified app warning on its own script | <https://developers.google.com/apps-script/guides/client-verification> | 2026-12-23 |
| Continue with Advanced > Go to {Project Name} | <https://developers.google.com/apps-script/api/troubleshoot-authentication-authorization> | 2026-12-23 |
| `@OnlyCurrentDoc` limits access to the one Sheet; people using an execute-as-me app aren't asked for permission | <https://developers.google.com/apps-script/guides/services/authorization> | 2026-12-23 |
| 30 simultaneous runs per user; 100 email recipients a day on a personal account | <https://developers.google.com/apps-script/guides/services/quotas> | 2026-12-23 |
| Script lock, and flushing before it is released | <https://developers.google.com/apps-script/reference/lock/lock> | 2026-12-23 |
| Cache entries last at most six hours | <https://developers.google.com/apps-script/reference/cache/cache> | 2026-12-23 |
| A value starting with `=` is read as a formula | <https://developers.google.com/apps-script/reference/spreadsheet/range> | 2026-12-23 |
| A leading apostrophe marks text | <https://support.google.com/docs/answer/3094285> | 2026-12-23 |

## Webhooks

| Fact | Source | Checked |
| --- | --- | --- |
| Zapier: a page may post to a Catch Hook if it sets no custom Content-Type; bodies must be valid JSON, XML or form data | <https://help.zapier.com/hc/en-us/articles/8496291737485-Troubleshoot-webhooks-in-Zapier> | 2026-12-23 |
| Zapier: Webhooks by Zapier, Catch Hook, Pick Off A Child Key, Copy, Test trigger; an address can keep answering 200 for hours after a Zap is off | <https://help.zapier.com/hc/en-us/articles/8496288690317-Trigger-Classic-Zaps-from-webhooks> | 2026-12-23 |
| Zapier: a published Zap is on | <https://help.zapier.com/hc/en-us/articles/8496309697421-What-is-a-Classic-Zap> | 2026-12-23 |
| Zapier: webhooks aren't in the Free plan | <https://docs.zapier.com/zaps/zap-limitations> | 2026-12-23 |
| Zapier: the 14-day trial includes webhooks | <https://help.zapier.com/hc/en-us/articles/8496197192461-Get-started-with-your-free-Zapier-trial> | 2026-12-23 |
| Zapier: over 10,000 apps, so "7,000+ more" is safe; Notion, Airtable, HubSpot and Microsoft Excel are among them | <https://zapier.com/apps> | 2026-12-23 |
| Make: Custom webhook, Add, Successfully determined, Detect new values; takes JSON. Nothing about posting from a page | <https://apps.make.com/gateway> | 2026-12-23 |
| Make: Immediately as data arrives | <https://help.make.com/schedule-a-scenario> | 2026-12-23 |
| n8n: Test URL, Production URL, Listen for test event, HTTP Method, Publish | <https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/> | 2026-12-23 |

## Email checks

| Fact | Source | Checked |
| --- | --- | --- |
| How checkemail scores an address, and that it doesn't store or log them | <https://github.com/SaiAkashNeela/checkemail> | 2026-12-23 |

## Discord

Only for links made before webhooks replaced it.

| Fact | Source | Checked |
| --- | --- | --- |
| Execute Webhook, the `wait` option, ten embeds a message | <https://docs.discord.com/developers/resources/webhook> | 2026-12-23 |
| Embed limits (25 fields, 1,024 characters a field, 6,000 a message) and `allowed_mentions` | <https://docs.discord.com/developers/resources/message> | 2026-12-23 |
| 429 responses and `Retry-After` | <https://docs.discord.com/developers/topics/rate-limits> | 2026-12-23 |

## Typeform

Prices in US dollars.

| Fact | Source | Checked |
| --- | --- | --- |
| Free plan: unlimited forms, 10 responses a month across all of them, with branching, scores and calculations. Unused responses don't roll over | <https://www.typeform.com/pricing> | 2026-12-23 |
| Basic $28 a month billed yearly or $39 billed monthly, 100 responses, 1 user | <https://www.typeform.com/pricing> | 2026-12-23 |
| Plus 1,000 responses, 3 users. Business 5 users | <https://www.typeform.com/pricing> | 2026-12-23 |
| File uploads, payments and partial responses need a paid plan | <https://www.typeform.com/pricing> | 2026-12-23 |
| At 100% of the limit, forms go private until the next month or an upgrade | <https://www.typeform.com/pricing> | 2026-12-23 |
| Emails at 90% and 100% of the limit; paid plans can add responses, up to a maximum | <https://www.typeform.com/pricing> | 2026-12-23 |
| Responses download as XLSX or CSV | <https://www.typeform.com/pricing> | 2026-12-23 |
| Connects to HubSpot, Slack and Mailchimp | <https://www.typeform.com/connect> | 2026-12-23 |

## Google Forms

| Fact | Source | Checked |
| --- | --- | --- |
| Free for personal use | <https://www.google.com/intx/en/forms/about/> | 2026-12-23 |
| Building a form needs a Google account | <https://docs.google.com/forms/> | 2026-12-23 |
| 500,000 responses and 1 GB a form; syncing may stop above 100,000; Link to Sheets | <https://support.google.com/docs/answer/139706> | 2026-12-23 |
| Go to section based on answer | <https://support.google.com/docs/answer/141062> | 2026-12-23 |
| File uploads need sign-in | <https://support.google.com/docs/answer/7322334> | 2026-12-23 |
| Collaborators | <https://support.google.com/docs/answer/2917111> | 2026-12-23 |
| Quizzes with answer keys, points and feedback | <https://support.google.com/docs/answer/7032287> | 2026-12-23 |
| Charts, and editing after a form is made | <https://workspace.google.com/products/forms/> | 2026-12-23 |

## Cloudflare

| Fact | Source | Checked |
| --- | --- | --- |
| Email Service keeps delivery data for 31 days, including from, to, subject and status. No message body is among the listed fields | <https://developers.cloudflare.com/email-service/observability/metrics-analytics/> | 2026-12-23 |
| Email preview stores sent messages for about seven days while it is on. It is on by default for new domains and can be switched off for each domain | <https://developers.cloudflare.com/email-service/configuration/domains/> | 2026-12-23 |
| Suppressed addresses: spam complaints and lasting hard bounces don’t expire, other hard bounces last seven days, soft bounces 24 hours by default | <https://developers.cloudflare.com/email-service/concepts/suppressions/> | 2026-12-23 |
| Email Service has a daily sending limit for each account | <https://developers.cloudflare.com/email-service/platform/limits/> | 2026-12-23 |
| The Turnstile script loads from `challenges.cloudflare.com` | <https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/> | 2026-12-23 |
| Turnstile processes the IP address, TLS fingerprint, user agent, sitekey and origin to tell people from bots | <https://www.cloudflare.com/turnstile-privacy-policy/> | 2026-12-23 |
| KV changes can take 60 seconds or more to show everywhere | <https://developers.cloudflare.com/kv/concepts/how-kv-works/> | 2026-12-23 |

## PilotFox

| Fact | Source | Checked |
| --- | --- | --- |
| What each event and replay holds. The part of an address after `#` isn’t sent, unless it’s a hash route. Replays are kept 30 days | <https://docs.pilotfox.app/docs/privacy/data-stored/> | 2026-12-23 |

## Standards and hosting

| Fact | Source | Checked |
| --- | --- | --- |
| A `text/plain` POST needs no preflight; how fetch follows a redirect after POST | <https://fetch.spec.whatwg.org/> | 2026-12-23 |
| `mailto:` encoding: `%0D%0A` for line breaks, `%20` for spaces | <https://www.rfc-editor.org/rfc/rfc6068.txt> | 2026-12-23 |
| Redirects are checked against `connect-src` | <https://w3c.github.io/webappsec-csp/> | 2026-12-23 |
| `deflate-raw` browser support | <https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream> | 2026-12-23 |
| `_headers` syntax, joining and removing rules | <https://developers.cloudflare.com/pages/configuration/headers/> | 2026-12-23 |
| Clean addresses and `404.html` | <https://developers.cloudflare.com/pages/configuration/serving-pages/> | 2026-12-23 |
