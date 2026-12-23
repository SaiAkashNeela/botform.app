# Third-party files

The site has no code dependencies. The QR encoder, the inflate fallback and the bot drawings were written for this project.

| What | Where | Licence |
| --- | --- | --- |
| Onest, Latin subset. Copyright 2021 The Onest Project Authors (<https://github.com/googlefonts/onest>) | `src/static/assets/fonts/onest-latin.woff2` | [SIL Open Font License 1.1](src/static/assets/fonts/OFL-Onest.txt) |
| Geist Mono, Latin subset. Copyright 2024 The Geist Project Authors (<https://github.com/vercel/geist-font>) | `src/static/assets/fonts/geist-mono-latin.woff2` | [SIL Open Font License 1.1](src/static/assets/fonts/OFL-GeistMono.txt) |

The Worker uses one library, [`@isan3/checkemail`](https://github.com/SaiAkashNeela/checkemail) 1.0.28 (MIT, by Sai Akash Neela), with its lists of disposable domains. It has no dependencies of its own.

Scripts from other hosts: PilotFox analytics and its session recorder (<https://pilotfox.app/api/s.js>, <https://pilotfox.app/api/r.js>), and Cloudflare Turnstile (<https://challenges.cloudflare.com/turnstile/v0/api.js>), which the builder loads only when someone verifies an email address.
