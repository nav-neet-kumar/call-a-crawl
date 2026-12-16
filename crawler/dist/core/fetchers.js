import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync } from 'node:fs';
import { LIMITS } from './types.js';
import { isAllowedScope } from './url.js';
const BROWSER_CACHE_DIR = join(tmpdir(), 'call-a-crawl-cache');
const MAX_REDIRECTS = 10;
const HTTP_TIMEOUT_MS = 20_000;
function isHtml(contentType) {
    return !contentType || /html|xml/i.test(contentType);
}
async function readCapped(res, cap) {
    if (!res.body)
        return '';
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        total += value.byteLength;
        if (total > cap) {
            chunks.push(value.subarray(0, value.byteLength - (total - cap)));
            await reader.cancel().catch(() => undefined);
            break;
        }
        chunks.push(value);
    }
    return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
}
/** Direct HTTP fetch. Follows redirects manually with scope check and redirect chain recording. */
export async function httpFetch(url, startOrigin, userAgent, 
/** Read the body whatever the content type (used for robots.txt, which is text/plain). */
forceText = false, subdomainMode = 'apex_www', allowCrossOriginRedirect = false, externalSignal, extraHeaders) {
    const t0 = Date.now();
    let current = url;
    const redirectChain = [];
    try {
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (externalSignal?.aborted) {
                return {
                    status: null,
                    finalUrl: current,
                    contentType: null,
                    html: null,
                    redirectChain,
                    error: 'Crawl stopped by user',
                    durationMs: Date.now() - t0,
                };
            }
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), HTTP_TIMEOUT_MS);
            const onAbort = () => ctl.abort();
            externalSignal?.addEventListener('abort', onAbort, { once: true });
            let res;
            try {
                const reqHeaders = {
                    'user-agent': userAgent,
                    accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
                    ...(new URL(current).origin === new URL(url).origin ? (extraHeaders || {}) : {}),
                };
                res = await fetch(current, {
                    redirect: 'manual',
                    signal: ctl.signal,
                    headers: reqHeaders,
                });
            if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
                const next = new URL(res.headers.get('location'), current).href;
                await res.body?.cancel().catch(() => undefined);
                redirectChain.push({ url: current, status: res.status });
                if (!allowCrossOriginRedirect && !isAllowedScope(next, startOrigin, subdomainMode)) {
                    return {
                        status: res.status,
                        finalUrl: current,
                        contentType: null,
                        html: null,
                        redirectChain,
                        crossOriginRedirect: next,
                        durationMs: Date.now() - t0,
                    };
                }
                current = next;
                continue;
            }
            const contentType = res.headers.get('content-type');
            const html = forceText || isHtml(contentType) ? await readCapped(res, LIMITS.maxBodyBytes) : null;
            if (html === null)
                await res.body?.cancel().catch(() => undefined);
            return { status: res.status, finalUrl: current, contentType, html, redirectChain, durationMs: Date.now() - t0 };
            } finally {
                clearTimeout(timer);
                externalSignal?.removeEventListener('abort', onAbort);
            }
        }
        return {
            status: null,
            finalUrl: current,
            contentType: null,
            html: null,
            redirectChain,
            error: 'Too many redirects',
            durationMs: Date.now() - t0,
        };
    }
    catch (e) {
        const err = e;
        const isUserAbort = externalSignal?.aborted;
        const msg = isUserAbort
            ? 'Crawl stopped by user'
            : err.name === 'AbortError'
                ? 'Request timed out'
                : err.cause?.message ?? err.message;
        return {
            status: null,
            finalUrl: current,
            contentType: null,
            html: null,
            redirectChain,
            error: msg,
            durationMs: Date.now() - t0,
        };
    }
}
/** Standard (non-stealth) Chromium via Playwright, launched lazily. */
export class PlaywrightFetcher {
    browserPromise = null;
    userAgent;
    startOrigin;
    subdomainMode;
    sessionCookies;
    storageState;
    extraHeaders;
    constructor(arg1, arg2, subdomainMode = 'apex_www', sessionCookies, storageState, extraHeaders) {
        if (arg1.startsWith('http://') || arg1.startsWith('https://')) {
            this.startOrigin = arg1;
            this.userAgent = arg2;
        }
        else {
            this.userAgent = arg1;
            this.startOrigin = arg2;
        }
        this.subdomainMode = subdomainMode;
        this.sessionCookies = sessionCookies;
        this.storageState = storageState;
        this.extraHeaders = extraHeaders;
    }
    launch() {
        if (!this.browserPromise) {
            try {
                mkdirSync(BROWSER_CACHE_DIR, { recursive: true });
            }
            catch { }
            this.browserPromise = import('playwright').then(({ chromium }) => chromium.launch({
                headless: true,
                args: [
                    '--disable-dev-shm-usage',
                    '--no-sandbox',
                    `--disk-cache-dir=${BROWSER_CACHE_DIR}`,
                    '--disk-cache-size=104857600',
                ],
            }));
            this.browserPromise.catch(() => {
                this.browserPromise = null;
            });
        }
        return this.browserPromise;
    }
    async fetch(url, strategy, options) {
        const t0 = Date.now();
        let browser;
        try {
            browser = await this.launch();
        }
        catch (e) {
            return {
                status: null,
                finalUrl: url,
                contentType: null,
                html: null,
                error: `Browser unavailable: ${e.message.split('\n')[0]}. Run: npx playwright install chromium`,
                durationMs: Date.now() - t0,
                unavailable: true,
            };
        }
        const contextOptions = { userAgent: this.userAgent };
        if (this.extraHeaders && Object.keys(this.extraHeaders).length > 0) {
            contextOptions.extraHTTPHeaders = this.extraHeaders;
        }
        if (this.storageState) {
            contextOptions.storageState = this.storageState;
        }
        const context = await browser.newContext(contextOptions);
        if (this.sessionCookies && this.sessionCookies.length > 0) {
            try {
                const pwCookies = this.sessionCookies.map((c) => {
                    let domain = c.domain ? c.domain.trim() : '';
                    if (domain && !domain.startsWith('.'))
                        domain = `.${domain}`;
                    return {
                        name: c.name,
                        value: c.value,
                        domain: domain || undefined,
                        url: domain ? undefined : url,
                        path: c.path || '/',
                        expires: typeof c.expires === 'number' && c.expires > 0 ? c.expires : -1,
                        httpOnly: Boolean(c.httpOnly),
                        secure: Boolean(c.secure),
                        sameSite: (c.sameSite === 'Strict' || c.sameSite === 'Lax' || c.sameSite === 'None') ? c.sameSite : 'Lax',
                    };
                });
                await context.addCookies(pwCookies).catch(() => undefined);
            }
            catch { }
        }
        const redirectChain = [];
        try {
            const page = await context.newPage();
            page.on('response', (res) => {
                const s = res.status();
                if (s >= 300 && s < 400) {
                    redirectChain.push({ url: res.url(), status: s });
                }
            });
            await page.route('**/*', (route) => {
                const type = route.request().resourceType();
                if (type === 'image' || type === 'media' || type === 'font') {
                    route.abort().catch(() => undefined);
                }
                else {
                    route.continue().catch(() => undefined);
                }
            });
            const response = await page.goto(url, { waitUntil: strategy, timeout: 30_000 });
            if (strategy === 'commit') {
                await page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => undefined);
            }
            if (options?.waitForSelector) {
                await page.waitForSelector(options.waitForSelector, { timeout: 10_000 }).catch(() => undefined);
            }
            if (options?.waitForMs && options.waitForMs > 0) {
                await page.waitForTimeout(Math.min(options.waitForMs, 10_000)).catch(() => undefined);
            }
            let hydration = 'not_needed';
            const h0 = Date.now();
            const thin = await page
                .evaluate(() => (document.body?.innerText ?? '').trim().split(/\s+/).filter(Boolean).length < 30)
                .catch(() => false);
            if (thin) {
                hydration = 'hydrated';
                await page
                    .waitForFunction(() => (document.body?.innerText ?? '').trim().split(/\s+/).filter(Boolean).length >= 30, null, { timeout: 5_000 })
                    .catch(() => {
                    hydration = 'timeout';
                });
            }
            const hydrationMs = Date.now() - h0;
            const finalUrl = page.url();
            if (!options?.allowCrossOrigin && !isAllowedScope(finalUrl, this.startOrigin, this.subdomainMode)) {
                return {
                    status: response?.status() ?? null,
                    finalUrl: url,
                    contentType: null,
                    html: null,
                    redirectChain,
                    crossOriginRedirect: finalUrl,
                    durationMs: Date.now() - t0,
                };
            }
            const html = await page.content();
            return {
                status: response?.status() ?? null,
                finalUrl,
                contentType: (await response?.headerValue('content-type')) ?? 'text/html',
                html,
                redirectChain,
                durationMs: Date.now() - t0,
                hydration,
                hydrationMs,
            };
        }
        catch (e) {
            return {
                status: null,
                finalUrl: url,
                contentType: null,
                html: null,
                redirectChain,
                error: e.message.split('\n')[0] ?? 'Browser navigation failed',
                durationMs: Date.now() - t0,
            };
        }
        finally {
            await context.close().catch(() => undefined);
        }
    }
    async close() {
        if (!this.browserPromise)
            return;
        const b = await this.browserPromise.catch(() => null);
        this.browserPromise = null;
        await b?.close().catch(() => undefined);
    }
}
