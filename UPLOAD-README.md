# Call-a-Crawl — A Webline Cloud Product

Repository import kit, NOT a production release.
Extract this ZIP and upload the crawler/ and website/ directories to the root of nav-neet-kumar/call-a-crawl. Keep the existing .github/workflows/release.yml and root README.md. Do not upload this ZIP itself as a substitute for the extracted directories.

The crawler is the existing compiled JavaScript baseline, including package-lock.json and tests. The website is the existing email-download prototype. No binaries, node_modules, databases or credentials are included. The website download links refer to planned release assets, not verified published files. Do not deploy the website or tag a release until the approved changes below are implemented and tested. Old checksums are intentionally omitted.

## Approved changes pending
- Remove cookie fallback, cookie import/management and automatic challenge bypass if present, including backend routes and UI.
- Brand as Call-a-Crawl — A Webline Cloud Product.
- Simplify graph to internal links; move Page Extractor to Advanced Tools; merge Network Log with Activity Logs; rename Admin to Settings; move custom extraction to Advanced Crawl Settings; prioritize CSV, Excel, JSON and printable PDF; rename snapshots to Crawl History and Asset & Media Inventory to Website Assets.
- Keep other local features unless explicitly approved for removal.
- Public website: limited SEO and crawl only; do not enable remote fetching until SSRF, robots, redirects, rate limits and resource limits are tested. Deep inspection local only.
- Configure Cloudflare Pages, D1 and Turnstile before enabling email registration. Never commit secrets.
- Update GitHub Actions to build and test standard and standalone Windows/Linux ZIPs, generate fresh SHA256SUMS.txt, then publish only after review. Existing workflow currently builds standard ZIP only.
- Verify redistribution rights and licensing before publishing.

After uploading, run the workflow manually for validation only after the approved removals. Do not create a release tag yet.
