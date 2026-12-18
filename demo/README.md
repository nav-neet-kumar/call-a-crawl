# Invitation-only Call-a-Crawl demo

Run `node demo/test.mjs` with Node 24. Deploy worker.mjs as an ES module separately from Pages. Keep workers.dev and previews disabled. Bind DB to the dedicated call-a-crawl-demo-requests D1 database initialized with schema.sql. Set OWNER to the lowercase review email, ISSUER to the HTTPS Access team origin without trailing slash and AUD to the demo application's audience.

Protect demo.crawl.webline.cloud with a self-hosted Access application before attaching the Worker custom domain. Allow only explicitly approved email addresses with one-time PIN and 30-minute sessions. Public routes on crawl.webline.cloud are exactly /request-demo and / (homepage link insertion). Remove the homepage route to roll back the link independently.

Open /review on the demo host to see the latest 100 submissions. Verify requests independently. Approve by adding the exact address to the existing email list in the Call-a-Crawl Demo Access policy. Leave declined requests off the list. Notify approved visitors manually. Remove addresses and revoke active Access sessions to withdraw access. Requests remain in D1 until manually removed. The inbox does not grant access.

Source data comes from website/public/isitfree-audit-summary.csv and selected fields of website/public/reports/isitfree.webline.cloud.json. The summary and the five-page inspector reflect separate crawls.
