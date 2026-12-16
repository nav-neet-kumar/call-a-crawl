import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { extractAssets } from './assets.js';
import { runTechnicalAudit } from './auditor.js';
import { computeExtractionQuality, detectChallenge, extractCustomFields, extractPage, isLikelyJsShell } from './extract.js';
import { httpFetch } from './fetchers.js';
import { extractMainContent } from './readability.js';
import { allowAll, disallowAll, parseRobots } from './robots.js';
import { fetchAndParseSitemap } from './sitemap.js';
import { isAllowedScope } from './url.js';
import { cookiesToHeader } from './profile.js';
export function resolveErrorCode(status, outcome, error) {
    if (outcome === 'success')
        return null;
    if (outcome === 'skipped_robots')
        return 'ERR_ROBOTS_DISALLOWED';
    if (outcome === 'challenge')
        return 'ERR_ANTIBOT_CHALLENGE';
    if (outcome === 'rate_limited' || status === 429)
        return 'ERR_HTTP_429';
    if (status !== null) {
        if (status === 401)
            return 'ERR_HTTP_401';
        if (status === 403)
            return 'ERR_HTTP_403';
        if (status === 404)
            return 'ERR_HTTP_404';
        if (status === 500)
            return 'ERR_HTTP_500';
        if (status === 502)
            return 'ERR_HTTP_502';
        if (status === 503)
            return 'ERR_HTTP_503';
        if (status === 504)
            return 'ERR_HTTP_504';
    }
    const errStr = (error ?? '').toLowerCase();
    if (errStr.includes('cross-origin') || outcome === 'blocked') {
        if (status === 401)
            return 'ERR_HTTP_401';
        if (status === 403)
            return 'ERR_HTTP_403';
        return 'ERR_CROSS_ORIGIN_BLOCKED';
    }
    if (errStr.includes('timeout') || errStr.includes('timed out') || errStr.includes('etimedout'))
        return 'ERR_TIMEOUT';
    if (errStr.includes('enotfound') || errStr.includes('dns') || errStr.includes('name not resolved'))
        return 'ERR_DNS_LOOKUP';
    if (errStr.includes('econnrefused') || errStr.includes('connection refused'))
        return 'ERR_CONNECTION_REFUSED';
    if (errStr.includes('cert') || errStr.includes('ssl') || errStr.includes('tls') || errStr.includes('unable to verify the first certificate'))
        return 'ERR_SSL_CERT';
    if (errStr.includes('redirect loop') || errStr.includes('circular redirect'))
        return 'ERR_REDIRECT_LOOP';
    if (errStr.includes('too many redirects') || errStr.includes('max redirects'))
        return 'ERR_TOO_MANY_REDIRECTS';
    if (outcome === 'non_html' || errStr.includes('empty body'))
        return 'ERR_EMPTY_BODY';
    return 'ERR_UNKNOWN';
}
function computeContentHash(text) {
    const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normalized)
        return '';
    return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}
function httpVerdict(r) {
    if (r.crossOriginRedirect)
        return { outcome: 'cross_origin_redirect', fallback: null };
    if (r.error)
        return { outcome: 'network_error', fallback: 'network_error' };
    const s = r.status ?? 0;
    if (s === 429)
        return { outcome: 'rate_limited', fallback: null };
    if (s === 401 || s === 403 || s >= 500)
        return { outcome: 'http_error', fallback: `http_${s}` };
    if (s >= 400 || s >= 300)
        return { outcome: 'http_error', fallback: null };
    if (r.html === null)
        return { outcome: 'non_html', fallback: null };
    if (isLikelyJsShell(r.html))
        return { outcome: 'js_shell', fallback: 'js_shell' };
    return { outcome: 'ok', fallback: null };
}
function toAttempt(method, outcome, r, message) {
    const a = { method, outcome, status: r.status, durationMs: r.durationMs };
    const m = message ?? r.error ?? (r.crossOriginRedirect ? `Redirect to ${r.crossOriginRedirect} blocked (cross-origin)` : undefined);
    if (m)
        a.message = m;
    return a;
}
export class CrawlEngine {
    store;
    id;
    opts;
    makeBrowser;
    stopped = false;
    robotsPromise = null;
    browser = null;
    browserReady = false;
    active = 0;
    startOrigin;
    abortController = new AbortController();
    sessionProfile = null;
    constructor(store, id, opts, makeBrowser) {
        this.store = store;
        this.id = id;
        this.opts = opts;
        this.makeBrowser = makeBrowser;
        this.startOrigin = new URL(opts.startUrl).origin;
        if (opts.profileId) {
            this.sessionProfile = this.store.getProfile(opts.profileId);
            if (this.sessionProfile) {
                this.store.log(this.id, 'info', `Using session profile: "${this.sessionProfile.name}" (${this.sessionProfile.domain}) with ${this.sessionProfile.cookies?.length ?? 0} cookies`);
            }
            else {
                this.store.log(this.id, 'warn', `Specified session profile ID "${opts.profileId}" not found`);
            }
        }
    }
    getAuthHeaders(url) {
        if (!this.sessionProfile)
            return {};
        const headers = { ...(this.sessionProfile.headers || {}) };
        if (this.sessionProfile.cookies && this.sessionProfile.cookies.length > 0) {
            const cookieHeader = cookiesToHeader(this.sessionProfile.cookies, url);
            if (cookieHeader)
                headers['cookie'] = cookieHeader;
        }
        return headers;
    }
    stop() {
        this.stopped = true;
        try {
            this.abortController.abort();
        }
        catch { }
        this.browser?.close().catch(() => undefined);
        try {
            this.store.resetActive(this.id);
        }
        catch { }
    }
    async run() {
        this.store.log(this.id, 'info', `Crawl started: ${this.opts.startUrl}`);
        const isResume = this.store.counters(this.id).evaluated > 0;
        if (!isResume) {
            await this.discoverSitemaps();
        }
        const workers = Array.from({ length: this.opts.concurrency }, () => this.worker());
        await Promise.all(workers);
        await this.browser?.close().catch(() => undefined);
        const state = this.stopped ? 'stopped' : 'completed';
        this.store.log(this.id, 'info', state === 'stopped' ? 'Crawl stopped by user' : 'Crawl completed');
        if (!this.stopped) {
            try {
                this.store.log(this.id, 'info', 'Running technical SEO audit...');
                const findings = runTechnicalAudit(this.store, this.id);
                this.store.saveAuditFindings(this.id, findings);
                const summary = this.store.getAuditSummary(this.id);
                this.store.log(this.id, 'info', `Technical audit finished: ${findings.length} findings, Health Score: ${summary.healthScore}/100`);
            }
            catch (err) {
                this.store.log(this.id, 'error', `Technical audit error: ${err.message}`);
            }
        }
        return state;
    }
    async discoverSitemaps() {
        try {
            const robots = await this.getRobots();
            const candidates = new Set();
            for (const sm of robots.sitemaps) {
                if (isAllowedScope(sm, this.startOrigin, this.opts.subdomainMode))
                    candidates.add(sm);
            }
            candidates.add(`${this.startOrigin}/sitemap.xml`);
            candidates.add(`${this.startOrigin}/sitemap_index.xml`);
            let total = 0;
            for (const smUrl of candidates) {
                if (this.stopped)
                    break;
                try {
                    const urls = await fetchAndParseSitemap(smUrl, this.startOrigin, this.opts.userAgent);
                    for (const u of urls) {
                        if (this.opts.respectRobots && !robots.allowed(u))
                            continue;
                        if (this.store.enqueue(this.id, u, 1, this.opts.maxPages)) {
                            total++;
                        }
                    }
                }
                catch {
                    // best effort
                }
            }
            if (total > 0) {
                this.store.log(this.id, 'info', `Discovered and enqueued ${total} URL(s) from sitemaps`);
            }
        }
        catch (e) {
            this.store.log(this.id, 'warn', `Sitemap discovery warning: ${e.message}`);
        }
    }
    async worker() {
        while (!this.stopped) {
            const item = this.store.claim(this.id);
            if (!item) {
                if (this.active === 0 || this.stopped)
                    return;
                await sleep(25, undefined, { signal: this.abortController.signal }).catch(() => undefined);
                continue;
            }
            this.active++;
            try {
                if (this.stopped) {
                    this.store.resetActive(this.id);
                    return;
                }
                await this.processPage(item.url, item.depth);
            }
            catch (e) {
                if (!this.stopped) {
                    this.store.log(this.id, 'error', `Unexpected failure on ${item.url}: ${e.message}`);
                    this.store.savePage(this.id, this.blank(item.url, item.depth, 'error', e.message));
                }
            }
            finally {
                if (this.stopped) {
                    this.store.resetActive(this.id);
                }
                else {
                    this.store.markDone(this.id, item.url);
                }
                this.active--;
            }
        }
    }
    blank(url, depth, outcome, error) {
        return {
            url,
            finalUrl: null,
            statusCode: null,
            contentType: null,
            title: null,
            description: null,
            canonical: null,
            robots: null,
            h1: [],
            wordCount: 0,
            internalLinks: 0,
            externalLinks: 0,
            depth,
            fetchMethod: 'none',
            attempts: [],
            fallbackReason: null,
            redirectChain: [],
            contentHash: null,
            markdown: null,
            cleanHtml: null,
            jsDiff: null,
            durationMs: 0,
            outcome,
            errorCode: resolveErrorCode(null, outcome, error),
            error,
            quality: null,
            crawledAt: new Date().toISOString(),
        };
    }
    getRobots() {
        if (!this.robotsPromise) {
            this.robotsPromise = (async () => {
                const robotsUrl = `${this.startOrigin}/robots.txt`;
                const authHeaders = this.getAuthHeaders(robotsUrl);
                const r = await httpFetch(robotsUrl, this.startOrigin, this.opts.userAgent, true, 'apex_www', false, this.abortController.signal, authHeaders);
                if (r.error || r.status === null) {
                    this.store.log(this.id, 'warn', `robots.txt unreachable (${r.error}); treating as allow-all`);
                    return allowAll;
                }
                if (r.status >= 500) {
                    this.store.log(this.id, 'warn', `robots.txt returned ${r.status}; treating site as disallowed (RFC 9309)`);
                    return disallowAll;
                }
                if (r.status >= 400 || r.html === null) {
                    this.store.log(this.id, 'info', 'No robots.txt found; all paths allowed');
                    return allowAll;
                }
                this.store.log(this.id, 'info', 'robots.txt loaded');
                return parseRobots(r.html, this.opts.userAgent);
            })();
        }
        return this.robotsPromise;
    }
    async browserFetch(url, strategy) {
        if (this.stopped)
            return null;
        if (!this.browserReady) {
            this.browser = this.makeBrowser(this.opts, this.sessionProfile);
            this.browserReady = true;
        }
        return this.browser ? this.browser.fetch(url, strategy) : null;
    }
    async processPage(url, depth) {
        if (this.stopped)
            return;
        const t0 = Date.now();
        if (this.opts.respectRobots) {
            const robots = await this.getRobots();
            if (this.stopped)
                return;
            if (!robots.allowed(url)) {
                const p = this.blank(url, depth, 'skipped_robots', 'Disallowed by robots.txt');
                this.store.savePage(this.id, p);
                this.store.log(this.id, 'info', `[robots] skipped ${url}`);
                return;
            }
        }
        const minJitter = typeof this.opts.minJitterMs === 'number' ? Math.max(0, this.opts.minJitterMs) : 1;
        const maxJitter = typeof this.opts.maxJitterMs === 'number' ? Math.max(minJitter, this.opts.maxJitterMs) : 100;
        const jitterMs = Math.floor(Math.random() * (maxJitter - minJitter + 1)) + minJitter;
        const effectiveDelay = (this.opts.delayMs || 0) + jitterMs;
        if (effectiveDelay > 0) {
            await sleep(effectiveDelay, undefined, { signal: this.abortController.signal }).catch(() => undefined);
            if (this.stopped)
                return;
        }
        const attempts = [];
        let fallbackReason = null;
        const authHeaders = this.getAuthHeaders(url);
        // 1. Direct HTTP with smart retries & backoff
        let http = await httpFetch(url, this.startOrigin, this.opts.userAgent, false, this.opts.subdomainMode, false, this.abortController.signal, authHeaders);
        let retries = 0;
        const maxRetries = this.opts.maxRetries ?? 2;
        while (retries < maxRetries &&
            !this.stopped &&
            (http.error || (http.status !== null && [500, 502, 503, 504].includes(http.status)))) {
            retries++;
            const backoffMs = retries * 500;
            this.store.log(this.id, 'warn', `Retry ${retries}/${maxRetries} on ${url} (${http.error ?? `HTTP ${http.status}`}) after ${backoffMs}ms`);
            await sleep(backoffMs, undefined, { signal: this.abortController.signal }).catch(() => undefined);
            if (this.stopped)
                return;
            http = await httpFetch(url, this.startOrigin, this.opts.userAgent, false, this.opts.subdomainMode, false, this.abortController.signal, authHeaders);
        }
        if (this.stopped)
            return;
        const hv = httpVerdict(http);
        attempts.push(toAttempt(retries > 0 ? `http:retry_${retries}` : 'http', hv.outcome, http));
        let final = http;
        let method = http.status !== null ? 'http' : 'none';
        // 2-4. Browser fallback
        if (hv.fallback) {
            fallbackReason = hv.fallback;
            let b = await this.browserFetch(url, 'domcontentloaded');
            if (b) {
                const bv = this.browserVerdict(b);
                attempts.push(toAttempt('playwright:domcontentloaded', bv, b));
                if (b.hydration && b.hydration !== 'not_needed') {
                    attempts.push({
                        method: 'playwright:hydration_wait',
                        outcome: b.hydration === 'hydrated' ? 'hydrated' : 'still_shell',
                        status: b.status,
                        durationMs: b.hydrationMs ?? 0,
                    });
                }
                if (!b.unavailable && (b.error || (b.html !== null && isLikelyJsShell(b.html)))) {
                    const c = await this.browserFetch(url, 'commit');
                    if (c) {
                        attempts.push(toAttempt('playwright:commit', this.browserVerdict(c), c));
                        if (c.html !== null && !c.error)
                            b = c;
                        else if (!b.html)
                            b = c;
                    }
                }
                if (b.html !== null && !b.error && ((b.status ?? 0) < 400 || http.html === null)) {
                    final = b;
                    method = 'playwright';
                }
            }
            else {
                attempts.push({
                    method: 'playwright',
                    outcome: 'unavailable',
                    status: null,
                    durationMs: 0,
                    message: 'Browser fallback disabled',
                });
            }
        }
        // Canonical Seed Origin Adoption
        if (depth === 0 && (url === this.opts.startUrl || url === this.opts.startUrl + '/')) {
            const candidate = final.finalUrl || http.finalUrl;
            if (candidate && candidate !== url) {
                if (isAllowedScope(candidate, this.startOrigin, this.opts.subdomainMode)) {
                    const newOrigin = new URL(candidate).origin;
                    if (newOrigin !== this.startOrigin) {
                        this.startOrigin = newOrigin;
                        this.store.log(this.id, 'info', `Canonical redirect adopted: primary origin is now ${this.startOrigin}`);
                    }
                }
            }
        }
        // Authenticated Session & Cookie Fallback
        const cookieFallbackEnabled = this.opts.enableCookieFallback ?? (this.store.getSetting('cookieFallbackEnabled', 'true') === 'true');
        const isRestricted = (final.status === 401 ||
            final.status === 403 ||
            detectChallenge(final.html, final.status) ||
            detectChallenge(http.html, http.status));
        if (isRestricted && cookieFallbackEnabled && !this.stopped) {
            let fallbackProfile = this.sessionProfile;
            if (!fallbackProfile && this.opts.profileId) {
                fallbackProfile = this.store.getProfile(this.opts.profileId);
            }
            if (!fallbackProfile) {
                const fallbackProfileId = this.store.getSetting('cookieFallbackProfileId', '');
                if (fallbackProfileId) {
                    fallbackProfile = this.store.getProfile(fallbackProfileId);
                }
            }
            if (!fallbackProfile) {
                try {
                    fallbackProfile = this.store.findProfileForDomain(new URL(url).hostname);
                }
                catch { }
            }
            if (fallbackProfile && fallbackProfile.cookies && fallbackProfile.cookies.length > 0) {
                this.store.log(this.id, 'info', `Access restricted (${final.status ?? 'challenge'}). Attempting authenticated cookie fallback via profile "${fallbackProfile.name}"...`);
                // 1. Try authenticated HTTP fetch
                const fbHeaders = { ...(fallbackProfile.headers || {}) };
                const cookieStr = cookiesToHeader(fallbackProfile.cookies, url);
                if (cookieStr)
                    fbHeaders['cookie'] = cookieStr;
                const authHttp = await httpFetch(url, this.startOrigin, this.opts.userAgent, false, this.opts.subdomainMode, false, this.abortController.signal, fbHeaders);
                const authVerdict = httpVerdict(authHttp);
                attempts.push(toAttempt('cookie_fallback:http', authVerdict.outcome, authHttp));
                if (authHttp.html !== null && !authHttp.error && (authHttp.status ?? 0) < 400 && !detectChallenge(authHttp.html, authHttp.status)) {
                    final = authHttp;
                    method = 'http';
                    fallbackReason = 'authenticated_cookie_fallback';
                    this.store.log(this.id, 'info', `Authenticated cookie fallback succeeded for ${url} (HTTP ${authHttp.status})`);
                }
                else {
                    // 2. Try authenticated browser fetch
                    const authBrowser = this.makeBrowser(this.opts, fallbackProfile);
                    if (authBrowser) {
                        try {
                            const b = await authBrowser.fetch(url, 'domcontentloaded');
                            attempts.push(toAttempt('cookie_fallback:playwright', this.browserVerdict(b), b));
                            if (b.html !== null && !b.error && (b.status ?? 0) < 400 && !detectChallenge(b.html, b.status)) {
                                final = b;
                                method = 'playwright';
                                fallbackReason = 'authenticated_browser_cookie_fallback';
                                this.store.log(this.id, 'info', `Authenticated browser cookie fallback succeeded for ${url}`);
                            }
                        }
                        finally {
                            await authBrowser.close().catch(() => undefined);
                        }
                    }
                }
            }
        }
        // Evaluate final response
        const status = final.status;
        let outcome;
        let error = null;
        if (final.crossOriginRedirect) {
            outcome = 'blocked';
            error = `Cross-origin redirect to ${final.crossOriginRedirect} not followed`;
        }
        else if (detectChallenge(final.html, status) || detectChallenge(http.html, http.status)) {
            outcome = 'challenge';
            error = 'CAPTCHA or security challenge detected; not bypassed';
        }
        else if (status === 429) {
            outcome = 'rate_limited';
            error = 'HTTP 429 Too Many Requests; not retried';
        }
        else if (status === null) {
            outcome = 'error';
            error = final.error ?? http.error ?? 'Request failed';
        }
        else if (status === 401 || status === 403) {
            outcome = 'blocked';
            error = `HTTP ${status}: access denied`;
        }
        else if (status >= 400) {
            outcome = 'error';
            error = `HTTP ${status}`;
        }
        else if (final.html === null) {
            outcome = 'non_html';
        }
        else {
            outcome = 'success';
        }
        const page = this.blank(url, depth, outcome, error);
        page.finalUrl = final.finalUrl;
        page.statusCode = status;
        page.contentType = final.contentType;
        page.fetchMethod = method;
        page.attempts = attempts;
        page.fallbackReason = fallbackReason;
        page.redirectChain = final.redirectChain ?? [];
        page.errorCode = resolveErrorCode(status, outcome, error);
        if (final.html !== null && (status ?? 0) < 400 && final.status !== null && !final.crossOriginRedirect) {
            const ex = extractPage(final.html, final.finalUrl, this.startOrigin, this.opts.subdomainMode);
            const assets = extractAssets(final.html, final.finalUrl, this.startOrigin, this.opts.subdomainMode);
            const main = extractMainContent(final.html, final.finalUrl);
            page.title = ex.title || main.title;
            page.description = ex.description || main.metadata.description;
            page.canonical = ex.canonical || main.metadata.canonical;
            page.robots = ex.robots;
            page.h1 = ex.h1;
            page.wordCount = main.wordCount || ex.wordCount;
            page.internalLinks = ex.internalLinks.length;
            page.externalLinks = ex.externalLinks.length;
            page.markdown = main.markdown;
            page.cleanHtml = main.cleanHtml;
            page.assetCounts = {
                images: assets.counters.totalImages,
                missingAlt: assets.counters.missingAlt,
                scripts: assets.counters.totalScripts,
                stylesheets: assets.counters.totalStylesheets,
                documents: assets.counters.totalDocuments,
                forms: assets.counters.totalForms,
            };
            page.contentHash = computeContentHash((page.title ?? '') + ' ' + page.h1.join(' ') + ' ' + (page.description ?? '') + ' ' + page.wordCount);
            if (this.opts.customRules && this.opts.customRules.length > 0) {
                page.customFields = extractCustomFields(final.html, this.opts.customRules);
            }
            if (this.opts.enableExtractionQuality) {
                page.quality = computeExtractionQuality(final.html, ex.wordCount, main.wordCount, Boolean(page.title), Boolean(page.description), page.h1.length > 0);
            }
            if (method === 'playwright' && http.html !== null) {
                const rawEx = extractPage(http.html, http.finalUrl, this.startOrigin, this.opts.subdomainMode);
                page.jsDiff = {
                    rawWords: rawEx.wordCount,
                    renderedWords: page.wordCount,
                    rawInternalLinks: rawEx.internalLinks.length,
                    renderedInternalLinks: page.internalLinks,
                    injectedWordCount: Math.max(0, page.wordCount - rawEx.wordCount),
                    injectedLinksCount: Math.max(0, page.internalLinks - rawEx.internalLinks.length),
                };
            }
            this.store.addDetailedLinks(this.id, url, assets.detailedLinks);
            this.store.saveAssets(this.id, url, assets);
            if (depth < this.opts.maxDepth) {
                for (const link of ex.internalLinks)
                    this.store.enqueue(this.id, link, depth + 1, this.opts.maxPages);
            }
        }
        page.durationMs = Date.now() - t0;
        this.store.savePage(this.id, page);
        const sizeBytes = final.html ? Buffer.byteLength(final.html, 'utf8') : 0;
        this.store.recordNetworkLog({
            crawlId: this.id,
            timestamp: new Date().toISOString(),
            method: 'GET',
            url,
            statusCode: status,
            resourceType: 'document',
            engine: method,
            durationMs: page.durationMs,
            sizeBytes,
            contentType: page.contentType || 'text/html',
            outcome,
            error,
        });
        const via = method === 'playwright' ? 'browser' : 'http';
        const fb = fallbackReason ? ` fallback=${fallbackReason}` : '';
        this.store.log(this.id, outcome === 'success' || outcome === 'non_html' ? 'info' : 'warn', `[${status ?? 'ERR'}] ${outcome} via ${via}${fb} ${url} (${page.durationMs}ms)`);
    }
    browserVerdict(b) {
        if (b.unavailable)
            return 'unavailable';
        if (b.crossOriginRedirect)
            return 'cross_origin_redirect';
        if (b.error)
            return 'navigation_failed';
        if (b.status === 429)
            return 'rate_limited';
        if ((b.status ?? 0) >= 400)
            return 'http_error';
        if (b.html !== null && isLikelyJsShell(b.html))
            return 'js_shell';
        return 'ok';
    }
}
