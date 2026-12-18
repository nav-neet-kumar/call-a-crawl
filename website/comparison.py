"""Public product comparison. Review prices and version-specific limits together."""
from html import escape
from guide import shot

products = ('Call-a-Crawl Desktop', 'Screaming Frog SEO Spider', 'Firecrawl')
rows = [
    ('Free crawling', 'Up to 10,000 pages per crawl. No daily desktop quota.', 'Up to 500 URLs per crawl in the free edition.', 'Free local crawling. The free cloud plan includes 1,000 credits per month.'),
    ('Technical SEO', 'Health score, severity, evidence and fix recommendations.', 'Detailed issue filters, structured data validation and reporting. Some tools require a licence.', 'Returns page content and metadata for your own analysis.'),
    ('Internal links', 'Interactive graph, internal PageRank, potential orphan pages and broken link clusters.', 'Crawl visualisations, Link Score and orphan page analysis using additional URL sources.', 'Map URLs and collect links for downstream analysis.'),
    ('JavaScript', 'HTTP first, with optional Chromium for pages that need rendering.', 'JavaScript rendering with a paid licence.', 'Browser rendering locally or through the cloud service.'),
    ('Security checks', 'Mixed content and POST forms with no detected CSRF token. These are review flags.', 'Mixed content, insecure forms and missing security headers.', 'For a security review, use a dedicated audit workflow alongside extraction.'),
    ('Repeat audits', 'Local schedules, webhooks, saved history, audit comparisons and graph changes.', 'Scheduling, saved crawls and crawl comparison with a licence.', 'Automate through the API and receive crawl events by webhook.'),
    ('Data extraction', 'CSS rules, page text, metadata, HTML and Markdown bundles.', 'Licensed custom extraction using CSS selectors, XPath and regular expressions.', 'Markdown and structured outputs for applications and AI workflows.'),
    ('Storage and exports', 'Local SQLite snapshots, optional PostgreSQL or MySQL sync, Excel, CSV, PDF, JSON, HAR and graph exports.', 'Disk-backed crawl storage, reports and data exports.', 'Use the local tool or send cloud API results to your own storage.'),
    ('Automation and AI', 'Local REST API, command line and webhooks. No built-in MCP server in v0.9.2.', 'Command line and MCP integration for crawl automation.', 'Local MCP server, SDKs and managed web data APIs.'),
    ('Search analytics', 'No built-in Google Search Console or GA4 connection in v0.9.2.', 'Licensed Search Console and Google Analytics integrations.', 'Bring search analytics into your own data pipeline.'),
    ('Larger sites', '10,000-page hard limit per run in v0.9.2. Resource needs depend on the site.', 'The paid edition removes the 500-URL limit. Disk storage supports much larger crawls.', 'Local capacity depends on hardware. Cloud concurrency and credits depend on the plan.'),
]

def feature_matrix():
    head = ''.join(f'<th scope="col">{name}</th>' for name in products)
    body = ''
    for topic,*values in rows:
        cells = ''.join(f'<td data-product="{name}">{escape(value)}</td>' for name,value in zip(products,values))
        body += f'<tr><th scope="row">{topic}</th>{cells}</tr>'
    return f'''<div class="compare-controls" role="group" aria-label="Show products">
<button type="button" aria-pressed="true" data-show="all">All three</button>
<button type="button" aria-pressed="false" data-show="frog">vs Screaming Frog</button>
<button type="button" aria-pressed="false" data-show="fire">vs Firecrawl</button></div>
<table class="matrix"><caption>Desktop features and cloud services</caption>
<thead><tr><th scope="col">Capability</th>{head}</tr></thead><tbody>{body}</tbody></table>'''

def comparison():
    return '''<div class="comparison">
<div class="compare-links"><a href="#features">Features</a><a href="#cost">Pricing</a><a href="#speed">Speed test</a><a href="#engine">How it works</a><a href="#roadmap">Proposed upgrades</a><a href="#sources">Sources</a></div>
<section class="compare-intro"><div><small class="eyebrow">Free desktop edition · v0.9.2</small>
<h2>Up to 10,000 pages per crawl</h2>
<p>That’s 20 times the per-crawl limit of Screaming Frog’s free edition. Run an audit, export the findings to Excel and compare the next crawl without buying a licence or using cloud credits.</p>
<div class="row"><a class="button" href="/download/">Download Call-a-Crawl free</a><a href="/crawler/">Try 25 pages online →</a></div></div>'''+shot('workspace')+'''</section>
<p class="compare-note">The online checker covers one page per SEO check or up to 25 pages per crawl, with five shared live starts per day. The desktop app runs on Windows, Linux and macOS without that daily quota.</p>
<section id="features"><h2>Which crawler fits your work?</h2>
<dl class="features">
<dt>Call-a-Crawl</dt><dd>Choose it for recurring technical SEO audits, internal link analysis and data extraction on your computer. Crawl history stays in local SQLite unless you export or sync it.</dd>
<dt>Screaming Frog</dt><dd>Choose the licensed edition for very large sites, structured data validation or audits that combine crawl results with Search Console and Google Analytics.</dd>
<dt>Firecrawl</dt><dd>Choose it when your primary output is clean web content for an app or AI agent. Firecrawl Local runs on your computer. Cloud handles managed extraction and search.</dd></dl>
'''+feature_matrix()+'''
<p class="compare-note">Capabilities vary by edition. Security flags need manual review. An absent visible token alone does not establish a vulnerability. <a href="/features/">Browse all 31 Call-a-Crawl features →</a></p></section>
<section id="cost"><h2>What does each option cost?</h2>
<p>Prices checked 18 December 2026. A desktop licence, a crawl limit and a cloud credit measure different things. Firecrawl credit consumption depends on the operation.</p>
<dl class="features">
<dt>Call-a-Crawl</dt><dd><strong>Free</strong> for personal and commercial use. No desktop subscription or API key required. Redistribution requires permission. <a href="/terms/">Terms</a></dd>
<dt>Screaming Frog</dt><dd>Free up to 500 URLs. A single paid licence costs <strong>£199 per year</strong>. <a href="https://www.screamingfrog.co.uk/seo-spider/pricing/">Check licence pricing</a></dd>
<dt>Firecrawl Local</dt><dd><strong>Free</strong> for local scraping, mapping and crawling. Some operations can use Firecrawl Cloud. <a href="https://www.firecrawl.dev/blog/firecrawl-local">Local setup</a></dd>
<dt>Firecrawl Cloud</dt><dd>Free for 1,000 monthly credits. Hobby includes 5,000 credits and costs <strong>$19/month</strong> or $16/month billed annually. Standard includes 100,000 credits and costs <strong>$99/month</strong> or $83/month billed annually. <a href="https://www.firecrawl.dev/pricing">Check cloud pricing</a></dd></dl></section>
<section id="speed"><small class="eyebrow">Call-a-Crawl engine test · 500 static pages</small><h2>How much does concurrency help?</h2>
<p>Eight workers finished the local test in 2.32 seconds on average, about <strong>3.3 times as fast as one worker</strong>. All six runs fetched 500 of 500 pages. We tested Call-a-Crawl only. The results do not rank the three products by speed.</p>
<figure class="bench"><figcaption>Throughput in pages per second · higher is faster</figcaption>
<div><span>1 worker</span><meter min="0" max="220" value="65" aria-label="1 worker, pages per second"></meter><b>65</b><span>7.71 s</span></div>
<div><span>4 workers</span><meter min="0" max="220" value="168" aria-label="4 workers, pages per second"></meter><b>168</b><span>2.99 s</span></div>
<div><span>8 workers</span><meter min="0" max="220" value="216" aria-label="8 workers, pages per second"></meter><b>216</b><span>2.32 s</span></div></figure>
<details><summary>Test method and recorded times</summary><p>We ran the v0.9.2 engine against a local HTTP server with 500 interconnected HTML pages, 10 links per page and a simulated 10 ms response delay. Each run used a fresh SQLite database, zero configured delay, 0–1 ms jitter and no browser rendering. Timing included the final technical audit.</p>
<p>Run times in seconds were 8.01 and 7.40 with one worker, 3.03 and 2.94 with four, and 2.28 and 2.35 with eight. The chart uses the average time for each pair. Two runs per setting give an illustration, not a production forecast.</p></details>
<div class="field-example">'''+shot('audit')+'''<div><h3>What happened on a live site?</h3><p>The IsItFree example shown at the top of this page took 5 minutes 42 seconds for 2,000 pages, about 5.85 pages per second. Network latency, page size, rate limits and JavaScript can change throughput substantially.</p><small>Both screenshots show an earlier v0.7.0 crawl. Select either image to enlarge it.</small></div></div></section>
<section id="engine"><h2>How Call-a-Crawl handles a site</h2><dl class="features">
<dt>Discover each URL once</dt><dd>The queue combines sitemap entries, seed URLs and discovered links. A unique database key keeps repeated URLs out of the same crawl queue.</dd>
<dt>Fetch in parallel</dt><dd>The engine defaults to three workers and supports up to eight. Configure a delay and respect robots.txt and site limits. More workers can slow a crawl when the server is busy.</dd>
<dt>Render selectively</dt><dd>The crawler requests HTML first. If the response looks like a JavaScript shell, it can use Playwright with Chromium. This saves browser work on static pages.</dd>
<dt>Keep history on disk</dt><dd>SQLite uses indexes and write-ahead logging. The final audit still loads page records into memory, so large crawls can use substantial RAM.</dd>
<dt>Group potential duplicates</dt><dd>The current comparison uses a fingerprint of the title, H1 headings, description and word count. Pages with matching fingerprints can have different body text.</dd>
</dl><a href="/docs/#crawl">Follow the illustrated crawl guide →</a></section>
<section id="roadmap"><small class="eyebrow">Proposals for future versions</small><h2>Where performance could improve</h2>
<p>These are engineering proposals with no committed release date. The current desktop cap remains <strong>10,000 pages per crawl</strong>.</p>
<h3>1. Scale and accuracy</h3><p>Test progressively at 50,000, 100,000 and one million URLs. Measure coverage, peak memory and audit accuracy before raising the cap. Priorities include streaming audits, batched database writes, adaptive per-host concurrency, a bounded browser pool and automatic memory controls.</p>
<p>Other candidates include conditional requests with ETags and Last-Modified, full-text hashing and SimHash for near duplicates, WebGL graph rendering, live CPU and throughput metrics, and automatic recovery after crashes.</p>
<h3>2. Technical SEO</h3><p>Potential additions include Search Console and GA4 connections, Core Web Vitals, Lighthouse, structured data and hreflang validation, deeper redirect chain analysis, richer comparison dashboards and more passive security checks.</p>
<h3>3. Extraction and AI</h3><p>Ideas include an MCP server, AI-assisted JSON extraction, PDF and document parsing, content change alerts, a batch scraping API, local Ollama support and splitting text into chunks for retrieval systems.</p></section>
<section id="sources"><h2>Sources and scope</h2>
<p>This comparison was prepared by Webline Cloud, the publisher of Call-a-Crawl, using v0.9.2 and the vendor documentation below. Review current terms and prices before choosing a plan.</p>
<ul><li>Screaming Frog — <a href="https://www.screamingfrog.co.uk/seo-spider/pricing/">Pricing and editions</a>, <a href="https://www.screamingfrog.co.uk/seo-spider/tutorials/how-to-crawl-large-websites/">large crawls</a>, <a href="https://www.screamingfrog.co.uk/seo-spider/tutorials/link-score/">Link Score</a>, <a href="https://www.screamingfrog.co.uk/seo-spider/issues/security/">security checks</a> and <a href="https://www.screamingfrog.co.uk/blog/seo-spider-24/">MCP integration</a>.</li>
<li>Firecrawl — <a href="https://www.firecrawl.dev/pricing">Cloud plans</a>, <a href="https://www.firecrawl.dev/blog/firecrawl-local">Firecrawl Local</a> and <a href="https://docs.firecrawl.dev/features/crawl">Crawl API</a>.</li></ul></section>
<div class="strip"><div><strong>Try Call-a-Crawl on your own site</strong><p>Free for personal and commercial use.</p></div><a class="button" href="/download/">Download for desktop</a></div></div>'''
