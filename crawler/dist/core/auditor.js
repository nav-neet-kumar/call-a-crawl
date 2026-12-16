export function runTechnicalAudit(store, crawlId) {
    const pages = store.allPages(crawlId);
    if (!pages.length)
        return [];
    const findings = [];
    const now = new Date().toISOString();
    const pageByUrl = new Map();
    const pagesByHash = new Map();
    for (const p of pages) {
        pageByUrl.set(p.url, p);
        if (p.finalUrl && p.finalUrl !== p.url) {
            pageByUrl.set(p.finalUrl, p);
        }
        if (p.contentHash && (p.statusCode ?? 0) === 200 && p.wordCount > 20) {
            const list = pagesByHash.get(p.contentHash) ?? [];
            list.push(p.url);
            pagesByHash.set(p.contentHash, list);
        }
    }
    // 1. Page-level audit rules
    for (const p of pages) {
        const status = p.statusCode ?? 0;
        const isSuccess = status >= 200 && status < 300;
        // Rule: Broken Page (4xx)
        if (status >= 400 && status < 500) {
            findings.push({
                crawlId,
                targetUrl: p.url,
                issueId: 'SEO_BROKEN_PAGE_4XX',
                category: 'crawlability',
                severity: 'critical',
                confidence: 1.0,
                evidence: { statusCode: status, fetchMethod: p.fetchMethod, error: p.error },
                recommendation: 'Fix or restore the broken URL, or configure a 301 permanent redirect to a relevant live destination.',
                createdAt: now,
            });
        }
        // Rule: Server Error (5xx)
        if (status >= 500 && status < 600) {
            findings.push({
                crawlId,
                targetUrl: p.url,
                issueId: 'TECH_SERVER_ERROR_5XX',
                category: 'crawlability',
                severity: 'critical',
                confidence: 1.0,
                evidence: { statusCode: status, fetchMethod: p.fetchMethod, error: p.error },
                recommendation: 'Investigate application logs, database connection pools, or upstream gateway timeouts causing 5xx server errors.',
                createdAt: now,
            });
        }
        // Rule: Redirect Chain (>= 2 hops)
        if (p.redirectChain && p.redirectChain.length >= 2) {
            findings.push({
                crawlId,
                targetUrl: p.url,
                issueId: 'CRAWL_REDIRECT_CHAIN',
                category: 'crawlability',
                severity: 'medium',
                confidence: 1.0,
                evidence: { hopCount: p.redirectChain.length, hops: p.redirectChain, finalUrl: p.finalUrl },
                recommendation: 'Update internal links directly to the final destination URL to eliminate redirect latency and preserve link equity.',
                createdAt: now,
            });
        }
        // Rule: Blocked by robots.txt
        if (p.outcome === 'skipped_robots') {
            findings.push({
                crawlId,
                targetUrl: p.url,
                issueId: 'CRAWL_BLOCKED_ROBOTS',
                category: 'crawlability',
                severity: 'info',
                confidence: 1.0,
                evidence: { outcome: p.outcome, error: p.error },
                recommendation: 'Confirm whether search engine robots should intentionally be disallowed from crawling this path in robots.txt.',
                createdAt: now,
            });
        }
        // Rules for HTML 200 OK pages
        if (isSuccess && p.outcome === 'success') {
            // Rule: Meta Robots Noindex
            if (p.robots && /noindex/i.test(p.robots)) {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_INDEX_NOINDEX',
                    category: 'indexability',
                    severity: 'medium',
                    confidence: 1.0,
                    evidence: { robotsDirective: p.robots },
                    recommendation: 'Remove the noindex directive if you want this page indexed and eligible for search engine rankings.',
                    createdAt: now,
                });
            }
            // Rule: Canonical Missing
            if (!p.canonical) {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_CANONICAL_MISSING',
                    category: 'indexability',
                    severity: 'low',
                    confidence: 1.0,
                    evidence: { canonical: null },
                    recommendation: 'Add a self-referential <link rel="canonical"> tag to prevent duplicate content ambiguities.',
                    createdAt: now,
                });
            }
            else if (p.canonical !== p.url && p.canonical !== p.finalUrl) {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_CANONICAL_MISMATCH',
                    category: 'indexability',
                    severity: 'medium',
                    confidence: 0.95,
                    evidence: { declaredCanonical: p.canonical, actualUrl: p.url },
                    recommendation: 'Verify that canonicalizing this URL to an alternate destination is intended and properly configured.',
                    createdAt: now,
                });
            }
            // Rule: Title Missing
            if (!p.title || p.title.trim() === '') {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_TITLE_MISSING',
                    category: 'content',
                    severity: 'high',
                    confidence: 1.0,
                    evidence: { title: null },
                    recommendation: 'Add a concise, descriptive <title> tag between 30 and 60 characters.',
                    createdAt: now,
                });
            }
            else if (p.title.length < 30 || p.title.length > 60) {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_TITLE_LENGTH',
                    category: 'content',
                    severity: 'low',
                    confidence: 1.0,
                    evidence: { titleLength: p.title.length, title: p.title },
                    recommendation: `Adjust title length (${p.title.length} characters) to the optimal 30–60 character range to prevent truncation.`,
                    createdAt: now,
                });
            }
            // Rule: Meta Description Missing
            if (!p.description || p.description.trim() === '') {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_DESC_MISSING',
                    category: 'content',
                    severity: 'medium',
                    confidence: 1.0,
                    evidence: { description: null },
                    recommendation: 'Add an informative meta description between 120 and 160 characters to optimize search snippet click-through rates.',
                    createdAt: now,
                });
            }
            // Rule: H1 Heading Missing
            if (!p.h1 || p.h1.length === 0) {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_H1_MISSING',
                    category: 'content',
                    severity: 'high',
                    confidence: 1.0,
                    evidence: { h1Count: 0 },
                    recommendation: 'Add a single primary <h1> heading to clearly establish the main page topic for users and search engines.',
                    createdAt: now,
                });
            }
            else if (p.h1.length > 1) {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_H1_MULTIPLE',
                    category: 'content',
                    severity: 'low',
                    confidence: 1.0,
                    evidence: { h1Count: p.h1.length, headings: p.h1 },
                    recommendation: 'Consolidate multiple <h1> tags into one primary <h1> and use <h2> and <h3> for subheadings.',
                    createdAt: now,
                });
            }
            // Rule: Thin Content
            if (p.wordCount < 50) {
                findings.push({
                    crawlId,
                    targetUrl: p.url,
                    issueId: 'SEO_THIN_CONTENT',
                    category: 'content',
                    severity: 'medium',
                    confidence: 0.9,
                    evidence: { wordCount: p.wordCount },
                    recommendation: 'Expand page copy with substantive, authoritative content to avoid low-content search evaluation.',
                    createdAt: now,
                });
            }
            // Rule: Duplicate Content Hash
            if (p.contentHash) {
                const matches = pagesByHash.get(p.contentHash);
                if (matches && matches.length > 1 && matches[0] !== p.url) {
                    findings.push({
                        crawlId,
                        targetUrl: p.url,
                        issueId: 'SEO_DUPLICATE_CONTENT',
                        category: 'content',
                        severity: 'medium',
                        confidence: 0.95,
                        evidence: { duplicateUrls: matches.filter((u) => u !== p.url) },
                        recommendation: 'Differentiate body copy across duplicate pages or consolidate them with a canonical link.',
                        createdAt: now,
                    });
                }
            }
            // Rule: Orphan Page (no internal inlinks, depth > 0)
            if (p.depth > 0) {
                const inlinks = store.getInlinks(crawlId, p.url);
                if (inlinks.length === 0) {
                    findings.push({
                        crawlId,
                        targetUrl: p.url,
                        issueId: 'SEO_ORPHAN_PAGE',
                        category: 'links',
                        severity: 'medium',
                        confidence: 1.0,
                        evidence: { depth: p.depth, inlinksCount: 0 },
                        recommendation: 'Link this page from internal navigation, parent category hubs, or relevant articles to avoid orphan status.',
                        createdAt: now,
                    });
                }
            }
        }
    }
    // 2. Link-level audit rules (Broken Internal Links & Nofollow Internal)
    for (const p of pages) {
        const outlinks = store.getOutlinks(crawlId, p.url);
        for (const l of outlinks) {
            if (l.internal) {
                const targetPage = pageByUrl.get(l.to);
                if (targetPage && (targetPage.statusCode ?? 0) >= 400) {
                    findings.push({
                        crawlId,
                        targetUrl: p.url,
                        issueId: 'SEO_BROKEN_INTERNAL_LINK',
                        category: 'links',
                        severity: 'high',
                        confidence: 1.0,
                        evidence: { targetUrl: l.to, targetStatus: targetPage.statusCode },
                        recommendation: `Update the broken link href on ${p.url} pointing to ${l.to} (HTTP ${targetPage.statusCode}).`,
                        createdAt: now,
                    });
                }
            }
        }
    }
    // 3. Asset-level audit rules (Missing Alt Text & Mixed Content)
    const assetsRes = store.queryAssets(crawlId, { limit: 1_000_000 });
    for (const a of assetsRes.assets) {
        if (a.assetType === 'image' && (!a.alt || a.alt.trim() === '')) {
            findings.push({
                crawlId,
                targetUrl: a.pageUrl,
                issueId: 'SEO_IMG_MISSING_ALT',
                category: 'content',
                severity: 'medium',
                confidence: 1.0,
                evidence: { imageUrl: a.url, alt: a.alt },
                recommendation: `Add a descriptive alt attribute to image ${a.url} on ${a.pageUrl} for accessibility and image indexing.`,
                createdAt: now,
            });
        }
        if (a.pageUrl.startsWith('https://') && a.url.startsWith('http://')) {
            findings.push({
                crawlId,
                targetUrl: a.pageUrl,
                issueId: 'SEC_MIXED_CONTENT',
                category: 'security',
                severity: 'medium',
                confidence: 1.0,
                evidence: { assetUrl: a.url, assetType: a.assetType },
                recommendation: `Update insecure HTTP resource ${a.url} to HTTPS to eliminate mixed-content security warnings.`,
                createdAt: now,
            });
        }
    }
    // 4. Form-level audit rules (CSRF on POST Forms)
    const forms = store.queryForms(crawlId);
    for (const f of forms) {
        if (f.method === 'POST' && !f.hasCsrf) {
            findings.push({
                crawlId,
                targetUrl: f.pageUrl,
                issueId: 'SEC_FORM_UNPROTECTED',
                category: 'security',
                severity: 'high',
                confidence: 0.95,
                evidence: { action: f.action, method: 'POST', formId: f.formId },
                recommendation: `Include a secure CSRF anti-forgery token in the POST form submitting to ${f.action} on ${f.pageUrl}.`,
                createdAt: now,
            });
        }
    }
    return findings;
}
