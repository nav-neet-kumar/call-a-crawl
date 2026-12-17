# Call-a-Crawl by Webline Cloud

Created by [Navneet Kumar (whoisnavneet.com)](https://whoisnavneet.com/)

[Website](https://crawl.webline.cloud/) · [Download 0.9.2](https://github.com/whoisnavneet/call-a-crawl/releases/tag/v0.9.2) · [Installation](crawler/docs/INSTALL.md) · [License](crawler/LICENSE.txt)

The desktop crawler uses local SQLite and runs independently on port 3001. Free for personal and commercial use. Redistribution of the author's code requires permission.

## Development

Use Node 22.13 or later. From crawler run npm ci and npm test. Install Chromium with npx playwright install chromium and set TEST_PDF=1 for PDF testing.

From website run python pages.py to generate the pages, then node --test test.mjs secure-egress/fetch.test.mjs and node browser.mjs. The browser test uses the local crawler project's Playwright installation. Run node build.mjs for the single-module Direct Upload entry point at ../worker.mjs. Upload public assets, _headers and _redirects, with that entry point as _worker.js and route /api/* to it.

Apply website/schema.sql to D1, bind DB, set the Turnstile secret as TURNSTILE_SECRET and configure the public site key in config.js. Enable global_fetch_strictly_public for same-zone requests. Keep PUBLIC_SCAN_ENABLED unset except on tested Cloudflare deployments. Global fetch at the Cloudflare edge is part of the security boundary. Never expose the public scanner through local development servers. The Node secure-egress prototype is separate from Pages.

Five verified scan starts per UTC day are shared across SEO and crawl modes. Each continuation consumes a single-use D1 digest. No target HTML is saved. Restricted robots directives can conservatively exclude additional pages. Online crawling does not execute JavaScript or follow redirects.
