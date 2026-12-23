# Security Audit Report — BotForm

| | |
|---|---|
| **Date** | 2026-12-23 |
| **Commit audited** | 039487c on v2 |
| **Remediation branch** | security-audit/2026-12-23 |
| **Scope** | The whole repository: static site, build script, browser code, Apps Script, and the Cloudflare Worker in `worker/`. DNS was read. Cloudflare, PilotFox and Doppler settings were not. |
| **Auditor** | Claude (Ironclad skill) |

## 1. Executive summary

BotForm was in good shape: there was no critical issue, no leaked secret and no known vulnerable dependency. The most serious bug let a tiny request keep the Worker busy for seconds, which would have slowed or stopped forms for everyone. It is fixed, and so is every other issue found in the code, each in its own commit.

Two risks remain because answers have no limits, which is the owner's decision: one script could use up the day's email quota, and the webhook relay could be aimed at someone else. One medium issue needs a DNS change, and one low one needs someone to watch email delivery. The Worker isn't live yet, so the bugs in it never reached the public.

Severity counts below are for security findings only.

| Severity | Found | Fixed | Open | Accepted |
|---|---|---|---|---|
| Critical | 0 | 0 | 0 | 0 |
| High | 2 | 1 | 0 | 1 |
| Medium | 7 | 5 | 1 | 1 |
| Low | 9 | 9 | 0 | 0 |
| Info | 1 | 1 | 0 | 0 |

## 2. Open action items (human required)

1. **Add two DNS records (SEC-017).** First confirm that nothing sends as `@botform.app`; I found no sign of it. Cloudflare dashboard → botform.app → DNS → Records → Add record:
   - Type `TXT`, name `_dmarc`, content `v=DMARC1; p=reject; sp=reject;`
   - Type `TXT`, name `@`, content `v=spf1 -all`

   `mail.botform.app` has its own records and isn't affected.
2. **Decide about floods of answers (SEC-018, SEC-019).**
   - *Recommended now, no code:* ask Cloudflare for a higher daily quota, and set an alert on the log line `answer email failed E_DAILY_LIMIT_EXCEEDED`.
   - *Only if Sai agrees:* a burst guard of 60 sends a minute for each visitor and form, with no daily total. It could slow a large group behind one address.
3. **Confirm "Drop suppressed recipients" is off.** Compute → Email Service → Email Sending → mail.botform.app → Settings. Off is the default. If it's on, an answer might look sent when nobody receives it.
4. **Watch email delivery (REL-013).** In the same place, look weekly at hard bounces (under 2%), complaints (under 0.1%) and the suppression list. In the Worker's log, search for `email failed`.
5. **Tell Sheet owners to paste the script again.** Scripts already pasted don't get REL-001, REL-004 or SEC-001.
6. **After the deploy:**
   - Submit `https://botform.app/sitemap.xml` in Google Search Console and Bing Webmaster Tools.
   - Refresh saved previews in Facebook's Sharing Debugger and LinkedIn's Post Inspector.
   - Share a short and a long link in WhatsApp, X and iMessage, and open each card.
   - Check that `/guide/webhook/` redirects to `/guides/webhook/`.
   - Make a few short links and open each at once, on two networks. None should be a 404 (REL-012).
7. **checkemail, in its own repository:** accept international endings such as `.рф`.
8. **Optional decision:** the class `rr-mask` on the builder's confirmed address and long link would hide them from recordings. It narrows tracking, so it wasn't done.

## 3. System overview

- **Site:** static HTML, CSS and ES modules, built by `build.mjs` with no dependencies and hosted on Cloudflare Pages.
- **Worker:** `botform.app/f/*` and `botform.app/api/*`, with one library (`@isan3/checkemail`). Two KV namespaces hold short links and stop choices. SQLite Durable Objects hold counters and receipts. Cloudflare Email Service sends the mail.
- **Entry points:** `GET /f/<id>`, `POST /api/links|verify|confirm|send|hook`, `DELETE /api/links/<id>`, `GET|POST /api/stop`, form links in the browser, and the `doPost` of each owner's Apps Script.
- **Trust boundaries:** a form link is untrusted wherever it's read: in a visitor's browser, in the builder, in the Worker, and in the script pasted into Google. Answers are checked again in the Worker, against the form.
- **Identity:** no accounts. A 6-digit code proves an email address, and the proof is a signature inside the form. A random key deletes a short link.
- **Sensitive data:** answers pass through and aren't stored or logged by the Worker. Short links store the form and where its answers go. PilotFox records visits, answers on the screen included, which the privacy page says.
- **Not live yet:** on 23 December 2026, `botform.app/api/stop` returned the static 404 page.

### Accepted design (owner decisions, not changed)

- No limits on answers. Limits apply only to codes, guesses and link creation.
- PilotFox is on everywhere with every feature. The fixes to SEC-014, 015 and 016 take private data off the page. They don't switch anything off.
- Email preview is off, and the quota is 5,000 a day (both from IRONCLAD.md, not checked).
- Two destinations. Old `sheet` and `discord` links keep working.
- Addresses are refused when disposable or scored under 65.
- "Free forever" copy, and access for all AI crawlers.

## 4. Methodology

**Phases:** recon, five parallel read-only hunts (browser and supply chain; Worker, caching and rate limits; email; SEO and previews; docs), fixes with one commit per finding, checks, gate. Every Ironclad skill applied, so none was skipped.

**Automated:** `node --test` (234 tests), 12 checks in Cloudflare's local runtime (Wrangler 4.122), browser flows in Chromium at 390, 820 and 1440 px, an overflow check of 14 pages at 12 widths, `npm audit` (0 known issues), and the Ironclad docs, SEO and preview checkers. PilotFox's live scripts and settings were run against a local copy, with every request caught, so nothing was sent.

**Not installed, so not run:** gitleaks, trufflehog, semgrep, osv-scanner and trivy. Secrets were searched for by pattern, history included, and code was reviewed by hand.

**Limits:**
- Nothing was tried on the live Worker, a real Google Sheet, real Zapier, Make or n8n accounts, or with real email.
- The local runtime used compatibility date 2026-08-18, the newest that Wrangler version supports. Production uses 2026-12-23.
- The preview checker follows absolute addresses. The three new pictures (`form`, `email`, `webhook`) return 404 on the live site until the deploy. All three are in the build.
- Line numbers are those at the audited commit.
- During the Worker hunt, one agent's clean-up command also stopped two unrelated processes on this machine: a `youtube-mcp` server, which is running again, and a headless Chromium tab under `~/.hermes`.

## 5. Findings

### SEC-007 — A 219-byte request could hold the Worker for seconds
| | |
|---|---|
| **Severity** | High |
| **Status** | Fixed |
| **CWE** | CWE-1333: Inefficient Regular Expression Complexity |
| **OWASP** | API4:2023 / A04:2021 |
| **Location** | `src/js/codec.js:119`, `src/js/schema.js:144`, `src/js/schema.js:154` |

**Description** — Three patterns trimmed the end of a text by retrying from every position, so a long run of `=`, `/` or `?` cost n². Compression made the hostile text tiny.

**Attack path** — `POST /api/hook`, `/api/send` or `/api/links` → `decode(payload)` → `checkDestination`. No sign-in needed; any script can set the `Origin` header.

**Impact** — One small request took 6 seconds of processor time, and other people’s requests waited behind it. The same text in a link froze the visitor’s tab.

**Remediation** — Length is checked before any pattern runs, and the padding is matched in one pass. In Cloudflare’s local runtime the same inputs now take 15 to 102 ms.

**Verification** — `3fbcd25`. test/codec.test.mjs: “no short text can keep the decoder busy”.

### SEC-018 — One script can use up the day’s email quota
| | |
|---|---|
| **Severity** | High |
| **Status** | Accepted risk (owner decision) |
| **CWE** | CWE-770: Allocation of Resources Without Limits |
| **OWASP** | API4:2023 |
| **Location** | `worker/src/email.js:90`, `worker/wrangler.jsonc:26` |

**Description** — Sending answers has no limit of ours, and the account can send 5,000 emails a day.

**Attack path** — Any public email form, or an address the attacker has verified → about 5,000 `POST /api/send` requests with valid answers and a new `key` each time.

**Impact** — Every form’s email, and verification codes, would fail until the quota resets. People are offered “Copy my answers”, so an answer isn’t lost silently.

**Remediation** — Not changed. The owner decided that answers have no limits. Options are under Open action items.

**Verification** — Not applicable: the decision is recorded in IRONCLAD.md.

### SEC-001 — A form title could run code in the owner’s Apps Script
| | |
|---|---|
| **Severity** | Medium |
| **Status** | Fixed |
| **CWE** | CWE-94: Code Injection |
| **OWASP** | A03:2021 |
| **Location** | `src/js/script.js:12` |

**Description** — The Sheet script was filled in slot by slot. A title that contained the next slot’s name was filled in again, unescaped.

**Attack path** — A shared “template” link with a crafted title → the victim copies the Sheet script, pastes it into Google and approves it.

**Impact** — The attacker’s code would run as the victim, with at least access to the Sheet of answers.

**Remediation** — All slots are filled in one pass, so filled-in text is never searched again.

**Verification** — `70b1572`. test/script.test.mjs.

### SEC-002 — A copied form kept its maker’s destination
| | |
|---|---|
| **Severity** | Medium |
| **Status** | Fixed |
| **CWE** | CWE-345: Insufficient Verification of Data Authenticity |
| **OWASP** | A04:2021 |
| **Location** | `src/js/build.js:570` |

**Description** — Opening someone else’s form in the builder kept the address its answers went to.

**Attack path** — The attacker shares a useful form → the victim edits it and presses Get link → answers go to the attacker.

**Impact** — Other people’s answers would reach a stranger, without anyone noticing.

**Remediation** — A destination is kept only if this browser has used it before. The cost: owners who open their own link in a new browser must enter it again.

**Verification** — `b60bd26`. test/links.test.mjs.

### SEC-006 — A stranger’s inbox could be filled with codes
| | |
|---|---|
| **Severity** | Medium |
| **Status** | Fixed |
| **CWE** | CWE-770: Allocation of Resources Without Limits |
| **OWASP** | API4:2023 |
| **Location** | `worker/src/email.js:46` |

**Description** — Codes were limited for each visitor, not for each address that receives them.

**Attack path** — Many networks, each passing Turnstile → `POST /api/verify` for one victim.

**Impact** — Email bombing from `mail.botform.app`, and spam reports against the domain that carries every form’s answers.

**Remediation** — An address gets at most five codes a day.

**Verification** — `f0ae87d`. test/worker.test.mjs: “nobody’s inbox can be filled with codes…”.

### SEC-008 — Links were unpacked before their size was checked
| | |
|---|---|
| **Severity** | Medium |
| **Status** | Fixed |
| **CWE** | CWE-409: Data Amplification |
| **OWASP** | API4:2023 |
| **Location** | `src/js/codec.js:71` |

**Description** — The browser’s `DecompressionStream` unpacks tens of megabytes before the code can count them.

**Attack path** — A 60 KB payload to `/api/hook` or `/api/send` that unpacks to 44 MB.

**Impact** — Twelve requests at once raised memory from 93 to 353 MB locally; production allows 128 MB. Whether Cloudflare counts this memory wasn’t checked.

**Remediation** — The site’s own small unpacker is always used. It stops at the limit while it writes. A 44 MB bomb now takes 19 ms.

**Verification** — `2fb672f`. test/codec.test.mjs: “a decompression bomb is refused before it unpacks”.

### SEC-016 — The stop link’s token reached analytics
| | |
|---|---|
| **Severity** | Medium |
| **Status** | Fixed |
| **CWE** | CWE-598: Sensitive Query Strings |
| **OWASP** | A01:2021 |
| **Location** | `src/js/tidy.js:1`, `worker/src/pages.js:96` |

**Description** — The token was removed from the address bar, but PilotFox’s page-speed event still sent the first address, and replays recorded the two buttons’ addresses.

**Attack path** — Owner opens the stop link → PilotFox’s scripts read the navigation entry and the page.

**Impact** — Anyone with access to the analytics could stop an owner’s email or turn it back on. Until SEC-013 the address also held the key to emailing them.

**Remediation** — The navigation entry is cleaned, and the buttons send the token as form data. They still work without JavaScript.

**Verification** — `1f8a1ee`, `0de77b1`. Checked in Chromium with PilotFox’s live scripts and settings, all requests caught locally; worker/checks/local.mjs.

### SEC-017 — botform.app has no DMARC or SPF record
| | |
|---|---|
| **Severity** | Medium |
| **Status** | Open: needs a DNS change |
| **CWE** | CWE-290: Authentication Bypass by Spoofing |
| **OWASP** | A05:2021 |
| **Location** | DNS for `botform.app` |

**Description** — `mail.botform.app` is set up correctly, but the main domain has neither record.

**Attack path** — Anyone can send email that claims to be from `anything@botform.app`.

**Impact** — Receivers have no instruction to refuse it.

**Remediation** — Needs a DNS change by the parent. See Open action items.

**Verification** — Not applicable: check with `dig +short TXT _dmarc.botform.app` afterwards.

### SEC-019 — The webhook relay can be aimed at anyone
| | |
|---|---|
| **Severity** | Medium |
| **Status** | Accepted risk (owner decision) |
| **CWE** | CWE-406: Network Amplification |
| **OWASP** | API4:2023 |
| **Location** | `worker/src/hook.js:12` |

**Description** — A form can name any public https address, without proof of owning it, and answers have no limit.

**Attack path** — A form with 60 long questions → repeated `POST /api/hook`. A 54-byte body produced a 38 KB one.

**Impact** — A flood of requests at a third party, with BotForm’s name on it. Nothing leaks back.

**Remediation** — Not changed, for the same reason as SEC-018. REL-011 removes the storage it left behind.

**Verification** — Not applicable: the decision is recorded in IRONCLAD.md.

### SEC-003 — A trailing dot got past the webhook host check
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-918: Server-Side Request Forgery |
| **OWASP** | A10:2021 |
| **Location** | `src/js/schema.js:80` |

**Description** — `https://localhost./` and `https://botform.app./` were accepted.

**Attack path** — Form destination, or a redirect → `hookUrl` → `fetch`.

**Impact** — Probably small: a Worker isn’t on a private network. It matters more to other people’s copies.

**Remediation** — The dot is removed before the check.

**Verification** — `558f7e6`. test/send.test.mjs.

### SEC-004 — Opening a link overwrote the saved draft
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-352: Cross-Site Request Forgery |
| **OWASP** | A01:2021 |
| **Location** | `src/js/build.js:547` |

**Description** — A visit to `/build/#edit=` replaced the draft at once.

**Attack path** — Any link to the builder.

**Impact** — Unsaved work was lost for good.

**Remediation** — The old draft stays saved until something is changed.

**Verification** — `2d012db`. Checked in Chromium; no automated test.

### SEC-009 — A code worked for an address that never asked
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-307: Excessive Authentication Attempts |
| **OWASP** | A07:2021 |
| **Location** | `worker/src/email.js:71` |

**Description** — Codes are calculated, so one was valid whether or not it had been sent.

**Attack path** — Guess codes across many addresses, never calling `/api/verify`.

**Impact** — About one stranger’s address confirmed for every 500,000 guesses, with no email to warn them.

**Remediation** — A code counts only for half an hour after somebody asked for one.

**Verification** — `9785e08`. test/worker.test.mjs: “a code is worth nothing for an address nobody asked about”.

### SEC-010 — Short-link storage could be filled slowly
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-770: Allocation of Resources Without Limits |
| **OWASP** | API4:2023 |
| **Location** | `worker/src/links.js:13` |

**Description** — Ten links a minute, all day, was 14,400 links that never expire.

**Attack path** — `POST /api/links` from a patient script.

**Impact** — Storage cost.

**Remediation** — 200 links a day for each visitor. The long link still works after that.

**Verification** — `12040f9`. test/worker.test.mjs: “one visitor gets 200 short links a day”.

### SEC-011 — One IPv6 household could look like thousands
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-799: Improper Control of Interaction Frequency |
| **OWASP** | API4:2023 |
| **Location** | `worker/src/tokens.js:49` |

**Description** — A shortened address (`2001:db8::a:b:c:d`) was split in the wrong place.

**Attack path** — A network whose middle groups are zero.

**Impact** — Per-visitor limits didn’t hold for it.

**Remediation** — Missing groups are filled in first.

**Verification** — `6a34d23`. test/worker.test.mjs: “visitors are counted without keeping their address”.

### SEC-012 — The stop page read a body of any size
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-770: Allocation of Resources Without Limits |
| **OWASP** | API4:2023 |
| **Location** | `worker/src/pages.js:109` |

**Description** — It used `request.formData()` with no limit.

**Attack path** — A valid stop link → a POST of up to 100 MB.

**Impact** — Memory use; a 90 MB body was accepted locally.

**Remediation** — It reads 1,000 bytes at most.

**Verification** — `517c872`. worker/checks/local.mjs.

### SEC-013 — Stop links held the key to emailing their owner
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-598: Sensitive Query Strings |
| **OWASP** | A07:2021 |
| **Location** | `worker/src/email.js:100` |

**Description** — The link contained the permanent proof of the owner’s address.

**Attack path** — An owner forwards an answer → the reader uses the address and proof in a form of their own.

**Impact** — Unwanted email to that owner, with wording the attacker chose.

**Remediation** — The link holds a one-way label instead. The Worker isn’t live yet, so no old links are affected.

**Verification** — `3e08c00`. test/worker.test.mjs: “answers reach the owner once…”.

### SEC-014 — Form titles were sent to analytics
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-359: Exposure of Private Information |
| **OWASP** | A01:2021 |
| **Location** | `worker/src/pages.js:69`, `src/js/f.js:57` |

**Description** — The page title carried the form’s title, and PilotFox sends page titles.

**Attack path** — Opening any form.

**Impact** — What a form is about was stored with each visit.

**Remediation** — The title is always “Form”. Link previews still name the form.

**Verification** — `a585881`. worker/checks/local.mjs.

### SEC-015 — Recordings of a short link held the packed form
| | |
|---|---|
| **Severity** | Low |
| **Status** | Fixed |
| **CWE** | CWE-359: Exposure of Private Information |
| **OWASP** | A01:2021 |
| **Location** | `worker/src/pages.js:68` |

**Description** — The form’s data sat in the page, where session replay copied it. For a Google Sheet or Zapier form it includes the delivery address.

**Attack path** — Opening a short link.

**Impact** — Delivery addresses were stored in recordings.

**Remediation** — The data is taken off the page before the recorder loads.

**Verification** — `cad7b4d`. Checked in Chromium with PilotFox’s live scripts, all requests caught locally.

### SEC-005 — The builder’s policy still allowed discord.com
| | |
|---|---|
| **Severity** | Info |
| **Status** | Fixed |
| **CWE** | CWE-1188: Insecure Default |
| **OWASP** | A05:2021 |
| **Location** | `src/static/_headers:26` |

**Description** — The builder never posts there.

**Attack path** — None known.

**Impact** — A place to send data if a script were ever injected.

**Remediation** — Removed from `/build/`. `/f/` needs it for old links.

**Verification** — `eb8e109`. test/send.test.mjs.

## 6. Social sharing & link previews

`check_social_meta.py`: no failures on pages whose pictures are already live.

| Page | og:title | og:image (size / dimensions) | twitter:card | Server-rendered? | Status |
|---|---|---|---|---|---|
| `/`, `/build/`, `/templates/`, `/about/`, `/privacy/` | Own title | home.png, 1200×630 | summary_large_image | Yes | Good |
| `/guides/google-sheets/` | Own title | sheets.png, 1200×630 | summary_large_image | Yes | Good |
| `/guides/email/`, `/guides/webhook/` | Own title | Own picture, 1200×630 | summary_large_image | Yes | Fixed; live after deploy |
| `/typeform-alternative/`, `/google-forms-alternative/` | Own title | Own picture, 1200×630 | summary_large_image | Yes | Good |
| `/templates/<name>/` (14) | Own title | Own picture, 1200×630 | summary_large_image | Yes | Good |
| `/f/#…` (long link) | Form | form.png, 1200×630 | summary_large_image | Yes, generic | Fixed; live after deploy |
| `/f/<id>` (short link) | The form's title | form.png, 1200×630 | summary_large_image | Yes, by the Worker | Fixed; live after deploy |

### SOC-001 — A shared form showed BotForm’s own advert
**Medium** · Forms have a neutral picture: “A few quick questions”. · `14698d9`

### SOC-002 — Long links pointed previews at an empty page
**Low** · Pages that aren’t indexed no longer send `og:url`. The effect in each app wasn’t confirmed. · `b525391`

### SOC-003 — The email and webhook guides reused the home picture
**Low** · Each has its own. · `693eb1a`

### SOC-004 — Share pictures had no alt text
**Low** · Added for Open Graph and X. · `c606f6e`

**Re-scrape** — see Open action items, number 6.

## 7. Reliability: caching, rate limiting & email

**Cache inventory**

| Key pattern | Data | TTL | Written by | Invalidated by | Status |
|---|---|---|---|---|---|
| `/f/<id>`, its 404, `/api/*` | Pages and JSON | `no-store` | Worker | — | Good |
| KV `LINKS` `<id>` | A form | 60 s at each location | `/api/links` | Delete, then up to about a minute | Good; REL-012 fixed |
| KV `STATE` `stop:…` | Stop choices | 60 s at each location | `/api/stop` | Undo, or verifying again | Good; the page says it can take a minute |
| Worker memory | DNS answers, domains only | 1 hour | Mailbox check | Time; 10,000 at most | Good |
| `/assets/*` | Scripts, styles, fonts | 1 year | Build | New name with each change | Good |
| `/widget.js` | Embed script | 1 hour | Build | Time | Good |
| Pages | HTML | Always checked again | Build | Deploy | Good |

No private data is shared between visitors in any cache.

**Rate-limit coverage**

| Endpoint | Abuse risk | Limit before | Limit after | Store (memory/Redis/DB/edge) | Status |
|---|---|---|---|---|---|
| `POST /api/verify` | Emailing strangers | Turnstile; 4 a minute, 10 a day per visitor | Also 5 a day per address | Edge + Durable Object | Protected |
| `POST /api/confirm` | Guessing codes | 10 a minute per visitor; 5 in 15 minutes, 20 a day per address | Also only codes that were asked for | Edge + Durable Object | Protected |
| `POST /api/links` | Filling storage | 10 a minute | Also 200 a day per visitor | Edge + Durable Object | Protected |
| `DELETE /api/links/<id>` | Guessing keys | 10 a minute; 24-byte key | Same | Edge | Protected |
| `POST /api/send` | Quota | None | None | — | Accepted (SEC-018) |
| `POST /api/hook` | Aimed at others | None | None | — | Accepted (SEC-019) |
| `/api/stop` | Memory | Signed token | Also 1,000 bytes at most | — | Protected |

**Email send paths**

| Send path | Mail type | Recipient query excludes leavers/undeliverable? | Failure handling | Status |
|---|---|---|---|---|
| `/api/verify` | Code | Undeliverable: yes. Stopped: no, because a code is the way back | Says whether the address or our side is at fault | Good |
| `/api/send` | Answers, to the owner | Yes: stop choices, and Cloudflare's suppression list | Brief limits are retried; otherwise "Copy my answers" | Good |

### REL-001 — A full Sheet lost answers and still said “sent”
**Medium** · `src/apps-script/Code.gs:56` · Answers to new questions were skipped once the Sheet had 100 columns. The script now refuses, and the person can copy their answers. · `8d8f76c` · test/script.test.mjs

### REL-002 — A corrected answer was dropped after a lost receipt
**Medium** · `src/js/chat.js:612` · The corrected answers reused the first send’s id, so they were treated as a repeat. A changed answer now gets a new id. · `50ba1f4` · Checked in Chromium; no automated test

### REL-005 — No working way back after “stop every email”
**Medium** · `src/js/share.js:41` · The browser kept the old proof and never asked for a new code. There’s now a “Verify again” button, and the stop page shows the current state. · `96eff7e` · worker/checks/local.mjs

### REL-006 — International domains such as müller.de were refused
**Medium** · `src/js/mailcheck.js:26` · The domain is converted before it’s checked. · `e466741` · test/mailcheck.test.mjs

### REL-011 — Counters were never fully deleted
**Medium** · `worker/src/tally.js:50` · Rows were removed, but one empty database stayed for each visitor, address and form. An empty one now deletes itself. · `13aefce` · test/worker.test.mjs: “the tally forgets on time…”

### REL-003 — Two tabs lost each other’s delete keys
**Low** · `src/js/links.js:55` · Each tab now merges what the other one saved. · `c0769af` · test/links.test.mjs

### REL-004 — Text such as “Dec 24” became a date in the Sheet
**Low** · `src/apps-script/Code.gs:89` · Text that Sheets would convert is marked as text. Not tried in a real Sheet. · `9177aad` · test/script.test.mjs

### REL-007 — The test button hid why an email was refused
**Low** · `src/js/share.js:83` · It now says whether emails are stopped, refused or need verifying again. · `60cd2cd` · test/send.test.mjs

### REL-008 — A brief sending limit lost the email
**Low** · `worker/src/email.js:61` · That one error is retried twice, after a short wait. No other error is. · `8a9ee61` · test/worker.test.mjs: “a moment of sending too fast…”

### REL-009 — Misspelt domains got no useful hint
**Low** · `src/js/mailcheck.js:16` · Common slips get “Did you mean me@gmail.com?”. · `31d4341` · test/mailcheck.test.mjs

### REL-010 — Emails promised a reply address they didn’t have
**Low** · `worker/src/email.js:108` · The line is left out when the reply address was refused. · `ea258c3` · test/worker.test.mjs: “one unusual reply address…”

### REL-012 — A new short link could be “not here” for a minute
**Low** · `worker/src/links.js:25` · Checking that an id was free made Cloudflare remember “not there”. The check now uses a call that isn’t described as cached. Based on Cloudflare’s documentation; not reproduced. · `109c864` · test/worker.test.mjs: “a taken id is never overwritten”

### REL-013 — Bounces and a paused account alert nobody
**Low** · **Open**, needs monitoring outside this repository. See Open action items, number 4.

## 8. Documentation

| File | Status | Notes |
|---|---|---|
| README.md | Fixed | Limits, routes, privacy and set-up match the code |
| AGENTS.md | Added | |
| CLAUDE.md (imports @AGENTS.md) | Added | |
| .env.example | Added | Also `worker/.dev.vars.example` |
| Privacy page | Fixed | Now matches what PilotFox was seen to send |
| SOURCES.md | Fixed | Three rows added |

DOC-002 and DOC-004 from the hunt became SEC-015 and SEC-016.

### DOC-001 — The privacy page and README said PilotFox receives the part after `#`. It doesn’t.
**High** · Corrected in `233554c`.

### DOC-003 — Nothing said that tapped choices are recorded at once, before Send.
**High** · Corrected in `b613341`.

### DOC-005 — Visit details and how long they’re kept were missing.
**Medium** · Corrected in `ff27857`.

### DOC-006 — Nothing said that recordings of the builder can show questions, a confirmed address and a long link.
**Medium** · Corrected in `a719b0b`.

### DOC-010 — Instructions for your own copy left out `SITE`, `REPO` and the analytics id.
**Medium** · Corrected in `2e6d827`.

### DOC-012 — No AGENTS.md, CLAUDE.md or example settings files.
**Medium** · Corrected in `2eba4c2`, `0ebd623`, `4826989`.

### DOC-007 — Clear draft leaves saved links and addresses, and the page didn’t say so.
**Low** · Corrected in `a719b0b`.

### DOC-008 — Older Discord and email links deliver differently.
**Low** · Corrected in `5a906e1`.

### DOC-009 — README misdescribed what happens under `/f/`.
**Low** · Corrected in `5ae33be`.

### DOC-011 — Three claims had no source.
**Low** · Corrected in `ce09437`.

### DOC-013 — Answer emails said BotForm “doesn’t keep them”. The Worker doesn’t, but recordings can show answers.
**Low** · Corrected in `ffa3254`.

### DOC-014 — The email guide didn’t say that a long link’s proof can be reused in other forms.
**Low** · Corrected in `12e3295`.

## 9. SEO & AI search

`check_seo.py`: 0 failures. Its two warnings are equal dates (true today) and no `llms-full.txt` (not worth building for a site this size).

| Check | Status | Notes |
|---|---|---|
| robots.txt (allow all, Sitemap line) | Pass | AI crawlers are named and allowed |
| Search & AI crawlers reach the site (CDN/WAF) | Pass | Live site, tried with six crawler names, not the real crawlers |
| sitemap.xml / index (valid, canonical URLs only, real lastmod) | Pass | 24 pages |
| llms.txt / llms-full.txt | Pass / not needed | |
| Server-rendered content & metadata | Pass | |
| Titles, descriptions, canonicals, h1, lang | Pass | The build stops on long ones |
| Structured data (JSON-LD) | Pass | Not run through Google's own test |
| hreflang (if multilingual) | Not applicable | English only |
| Core Web Vitals (LCP / INP / CLS) | Good in the lab | LCP 0.7–1.4 s, CLS 0, measured before the fixes. INP not measured |

### SEO-001 — All pages shared one date in the sitemap
**Impact** — Low · Each page and template has its own `updated` date. All are the same today, because the whole site changed today. · `de60635`

### SEO-002 — The Typeform page left out email and webhooks
**Impact** — Low · Description and opening paragraph now name all three. · `1cf4c6a`

## 10. Merge gate

**Ironclad merge gate: ✅ READY TO MERGE**

Base: `main` · Commit: `4826989` · 2026-12-23T13:45Z

| Check | Result | Details |
|---|---|---|
| Clean working tree | ✅ pass |  |
| Up to date with origin/main | ✅ pass |  |
| node build.mjs | ✅ pass | `node build.mjs` |
| cd worker && npm ci --no-audit --no-fund | ✅ pass | `cd worker && npm ci --no-audit --no-fund` |
| node --test | ✅ pass | `node --test` |
| cd worker && npm audit --audit-level=hig | ✅ pass | `cd worker && npm audit --audit-level=high` |
| No new skips/suppressions | ✅ pass |  |
| No secrets in branch | ⚠️ warn | pattern check only — gitleaks not installed |
| Dependency audit | ⚠️ warn | no audit tool available for this stack — note in PR |
| No open critical/high findings | ✅ pass |  |
| Docs up to date | ✅ pass | check_docs.py |
| SEO checks | ✅ pass | check_seo.py |
| Social preview checks | ✅ pass |  |

The gate reads only the findings in this repository. SEC-017 and REL-013 are open and sit in `infrastructure_actions` in `findings.json`, because no commit can close them.

## 11. Remediation log

| ID | Title | Commit | Test added | Notes |
|---|---|---|---|---|
| SEC-007 | A 219-byte request could hold the Worker for seconds | `3fbcd25` | test/codec.test.mjs: “no short text can keep the decoder busy” |  |
| SEC-001 | A form title could run code in the owner’s Apps Script | `70b1572` | test/script.test.mjs |  |
| SEC-002 | A copied form kept its maker’s destination | `b60bd26` | test/links.test.mjs |  |
| SEC-006 | A stranger’s inbox could be filled with codes | `f0ae87d` | test/worker.test.mjs: “nobody’s inbox can be filled with codes…” |  |
| SEC-008 | Links were unpacked before their size was checked | `2fb672f` | test/codec.test.mjs: “a decompression bomb is refused before it unpacks” |  |
| SEC-016 | The stop link’s token reached analytics | `1f8a1ee`, `0de77b1` | Checked in Chromium with PilotFox’s live scripts and settings, all requests caught locally; worker/checks/local.mjs |  |
| SEC-003 | A trailing dot got past the webhook host check | `558f7e6` | test/send.test.mjs |  |
| SEC-004 | Opening a link overwrote the saved draft | `2d012db` | Checked in Chromium; no automated test |  |
| SEC-009 | A code worked for an address that never asked | `9785e08` | test/worker.test.mjs: “a code is worth nothing for an address nobody asked about” |  |
| SEC-010 | Short-link storage could be filled slowly | `12040f9` | test/worker.test.mjs: “one visitor gets 200 short links a day” |  |
| SEC-011 | One IPv6 household could look like thousands | `6a34d23` | test/worker.test.mjs: “visitors are counted without keeping their address” |  |
| SEC-012 | The stop page read a body of any size | `517c872` | worker/checks/local.mjs |  |
| SEC-013 | Stop links held the key to emailing their owner | `3e08c00` | test/worker.test.mjs: “answers reach the owner once…” |  |
| SEC-014 | Form titles were sent to analytics | `a585881` | worker/checks/local.mjs |  |
| SEC-015 | Recordings of a short link held the packed form | `cad7b4d` | Checked in Chromium with PilotFox’s live scripts, all requests caught locally |  |
| SEC-005 | The builder’s policy still allowed discord.com | `eb8e109` | test/send.test.mjs |  |
| REL-001 | A full Sheet lost answers and still said “sent” | `8d8f76c` | test/script.test.mjs |  |
| REL-002 | A corrected answer was dropped after a lost receipt | `50ba1f4` | Checked in Chromium; no automated test |  |
| REL-005 | No working way back after “stop every email” | `96eff7e` | worker/checks/local.mjs |  |
| REL-006 | International domains such as müller.de were refused | `e466741` | test/mailcheck.test.mjs |  |
| REL-011 | Counters were never fully deleted | `13aefce` | test/worker.test.mjs: “the tally forgets on time…” |  |
| REL-003 | Two tabs lost each other’s delete keys | `c0769af` | test/links.test.mjs |  |
| REL-004 | Text such as “Dec 24” became a date in the Sheet | `9177aad` | test/script.test.mjs |  |
| REL-007 | The test button hid why an email was refused | `60cd2cd` | test/send.test.mjs |  |
| REL-008 | A brief sending limit lost the email | `8a9ee61` | test/worker.test.mjs: “a moment of sending too fast…” |  |
| REL-009 | Misspelt domains got no useful hint | `31d4341` | test/mailcheck.test.mjs |  |
| REL-010 | Emails promised a reply address they didn’t have | `ea258c3` | test/worker.test.mjs: “one unusual reply address…” |  |
| REL-012 | A new short link could be “not here” for a minute | `109c864` | test/worker.test.mjs: “a taken id is never overwritten” |  |
| SEO-001 | All pages shared one date in the sitemap | `de60635` | — |  |
| SEO-002 | The Typeform page left out email and webhooks | `1cf4c6a` | — |  |
| SOC-001 | A shared form showed BotForm’s own advert | `14698d9` | — |  |
| SOC-002 | Long links pointed previews at an empty page | `b525391` | — |  |
| SOC-003 | The email and webhook guides reused the home picture | `693eb1a` | — |  |
| SOC-004 | Share pictures had no alt text | `c606f6e` | — |  |
| DOC-001 | The privacy page and README said PilotFox receives the part after `#`. It doesn’t. | `233554c` | — |  |
| DOC-003 | Nothing said that tapped choices are recorded at once, before Send. | `b613341` | — |  |
| DOC-005 | Visit details and how long they’re kept were missing. | `ff27857` | — |  |
| DOC-006 | Nothing said that recordings of the builder can show questions, a confirmed address and a long link. | `a719b0b` | — |  |
| DOC-010 | Instructions for your own copy left out `SITE`, `REPO` and the analytics id. | `2e6d827` | — |  |
| DOC-012 | No AGENTS.md, CLAUDE.md or example settings files. | `2eba4c2`, `0ebd623`, `4826989` | — |  |
| DOC-007 | Clear draft leaves saved links and addresses, and the page didn’t say so. | `a719b0b` | — |  |
| DOC-008 | Older Discord and email links deliver differently. | `5a906e1` | — |  |
| DOC-009 | README misdescribed what happens under `/f/`. | `5ae33be` | — |  |
| DOC-011 | Three claims had no source. | `ce09437` | — |  |
| DOC-013 | Answer emails said BotForm “doesn’t keep them”. The Worker doesn’t, but recordings can show answers. | `ffa3254` | — |  |
| DOC-014 | The email guide didn’t say that a long link’s proof can be reused in other forms. | `12e3295` | — |  |

## 12. Scanner results not reported as findings

- **`noindex` and missing canonical on `/f/`, `/notice/` and the 404 page:** deliberate.
- **README "missing paths":** short file names and `text/plain`, not paths.
- **Google and Cloudflare ids in the repository:** public by design (Turnstile site key, account and KV ids).
- **No HSTS header:** browsers already treat all of `.app` as HTTPS-only.
- **Webhook names that point to private addresses:** a Worker isn't on a private network, and callers learn only a broad result.

## 13. Recommendations

- **CI:** run the merge gate on pull requests. There's no CI today. Adding it needs the owner's OK.
- **Secret scanning:** gitleaks as a pre-commit hook.
- **Dependencies:** Dependabot for `worker/`.
- **Processor limit:** set `limits.cpu_ms` in `wrangler.jsonc` as a backstop to SEC-007, after measuring `/api/verify`, which reads a 172 KB list on its first call.
- **Real accounts:** try the webhook guide once with real Zapier, Make and n8n accounts.

---
*Audit performed with Ironclad by [Sai Akash Neela](https://saiakashneela.com) · [GitHub](https://github.com/saiakashneela) · [X](https://x.com/thesaiakash)*
