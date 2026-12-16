# Call-a-Crawl 0.9.1 — maintenance release

## Changes
- Fixed scheduler UI/API request and response field mismatches, including zero depth.
- Fixed UTC daily/weekly scheduling and actual crawl IDs for automated runs; track completion and avoid overlapping runs for the same schedule.
- Fixed webhook configuration display and test result handling; report elapsed delivery time.
- Default launchers bind to loopback; wildcard binding no longer implicitly disables host checks. Added cross-origin mutation and cross-site API checks.
- HTTP timeout now covers body reads; cross-origin redirects no longer forward custom authentication headers.
- Consistent release version, normalized ZIP paths, macOS/Linux architecture-aware launcher, runnable package scripts and regression tests.
- Removed stale source maps and backup UI. Compiled JavaScript is the editable application source in this distribution; original TypeScript was not supplied.

## Verification
Run `bin/node_linux --test test/*.test.js` on Linux x64 or `bin\node.exe --test test/release.test.js` on Windows. Four regression tests cover scheduling, extraction, API contracts, host/origin protection and credential handling on redirects. Linux bundled runtime startup and JavaScript syntax checked.

## Limitations
Windows launchers, macOS, real external websites, Chromium rendering, external database connectors and full browser UI interactions have not been verified here. Chromium binaries are not bundled; install separately with `node node_modules/playwright/cli.js install chromium` (use bundled runtime if needed). This is a trusted local application, not an authenticated multi-user service. Do not expose it directly to the internet. Network isolation/SSRF defenses are not comprehensively audited. No original TypeScript source or original tests were included.
