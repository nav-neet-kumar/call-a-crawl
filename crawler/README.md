# Call-a-Crawl 0.9.1 — A Webline Cloud Product

## Standalone ZIP
Extract fully. Start with start.cmd on Windows or sh start.sh on Linux and macOS. Open http://127.0.0.1:3001. For optional rendering and PDF use the bundled bin/node (bin\node.exe on Windows) instead of node in the Chromium installation command below.

Supported platform: Windows, Linux and macOS (x64/ARM64 where supported by Node.js and Playwright).

## Standard ZIP installation
Extract the ZIP and open a terminal in the extracted directory.
Install Node.js 22.13+ with npm from https://nodejs.org/. Verify `node --version` and `npm --version`, then run `npm ci --omit=dev`.

```
node --version
node dist/cli.js serve
```
Open http://127.0.0.1:3001. Stop with Ctrl+C. No launcher is required.

## Configuration
Copy `config.env.example` to `config.env` and edit it. Start with:
```
node --env-file=config.env dist/cli.js serve
```
Keep HOST=127.0.0.1. Data is stored in ./data/webcrawler.db by default.

## Optional browser rendering
```
node node_modules/playwright/cli.js install chromium
```
Linux may require OS libraries: run the same command with `install-deps chromium` as an administrator on a supported distribution. Install Chromium as the application user. Internet is required for browser download.

## Tests and CLI
```
node --test test/release.test.js
node dist/cli.js help
```

## Server setup
See docs/SERVER.md, docs/TROUBLESHOOTING.md and deploy/. For system Node use the supplied system-node service variant and adjust the executable path to your installed Node. Never expose the unauthenticated engine directly to the public internet.

## Release limitations
Original TypeScript sources are unavailable; dist contains editable JavaScript. Browser binaries are not included. Bundled runtime redistribution rights and third-party notices must be reviewed before public distribution.
