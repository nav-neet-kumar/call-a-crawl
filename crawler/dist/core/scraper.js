import { httpFetch, PlaywrightFetcher } from './fetchers.js';
import { extractPage, isLikelyJsShell, detectChallenge } from './extract.js';
import { extractMainContent } from './readability.js';
import { extractStructuredMetadata } from './schema.js';
import { htmlToMarkdown } from './markdown.js';
import { normalizeUrl } from './url.js';
import { fetchRobots } from './robots.js';
import { fetchAndParseSitemap } from './sitemap.js';
import { cookiesToHeader } from './profile.js';
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (compatible; CallACrawl/0.3.0; +https://github.com/example/call-a-crawl)';
/**
 * Scrapes a single URL and extracts clean Markdown, cleaned HTML, raw HTML,
 * internal/external links, and rich structured metadata (JSON-LD, OpenGraph, Twitter).
 * Features autonomous adaptive HTTP-to-Playwright escalation.
 */
export async function scrapeUrl(options) {
    const norm = normalizeUrl(options.url);
    if (!norm) {
        return { success: false, error: 'Invalid URL provided' };
    }
    const formats = options.formats ?? ['markdown', 'metadata'];
    const onlyMainContent = options.onlyMainContent ?? true;
    const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    const origin = new URL(norm).origin;
    const subdomainMode = options.subdomainMode ?? 'all';
    let html = null;
    let finalUrl = norm;
    let statusCode = null;
    let errorMsg;
    const authHeaders = { ...(options.headers || {}) };
    if (options.cookies && options.cookies.length > 0) {
        const cookieHdr = cookiesToHeader(options.cookies, norm);
        if (cookieHdr)
            authHeaders['cookie'] = cookieHdr;
    }
    // 1. If forceBrowser is true, skip HTTP and use Playwright directly
    if (options.forceBrowser) {
        const pw = new PlaywrightFetcher(origin, userAgent, subdomainMode, options.cookies, options.storageState, options.headers);
        try {
            const res = await pw.fetch(norm, 'domcontentloaded', {
                waitForSelector: options.waitForSelector,
                waitForMs: options.waitForMs,
                allowCrossOrigin: true,
            });
            html = res.html;
            finalUrl = res.finalUrl || norm;
            statusCode = res.status;
            if (res.error)
                errorMsg = res.error;
        }
        finally {
            await pw.close();
        }
    }
    else {
        // Try HTTP fetch first
        const httpRes = await httpFetch(norm, origin, userAgent, false, subdomainMode, true, undefined, authHeaders);
        html = httpRes.html;
        finalUrl = httpRes.finalUrl || norm;
        statusCode = httpRes.status;
        // Check if we need to escalate to Playwright:
        // - JS shell (e.g. React/Vue empty root)
        // - Challenge (Cloudflare/CAPTCHA)
        // - Error or thin content
        const needsFallback = !html ||
            (statusCode !== null && statusCode >= 400) ||
            detectChallenge(html, statusCode) ||
            isLikelyJsShell(html);
        if (needsFallback) {
            const pw = new PlaywrightFetcher(origin, userAgent, subdomainMode, options.cookies, options.storageState, options.headers);
            try {
                const pwRes = await pw.fetch(norm, 'domcontentloaded', {
                    waitForSelector: options.waitForSelector,
                    waitForMs: options.waitForMs,
                    allowCrossOrigin: true,
                });
                if (pwRes.html && !pwRes.error) {
                    html = pwRes.html;
                    finalUrl = pwRes.finalUrl || norm;
                    statusCode = pwRes.status ?? statusCode;
                    errorMsg = undefined;
                }
                else if (!html) {
                    errorMsg = pwRes.error || httpRes.error || 'Failed to fetch content';
                }
            }
            finally {
                await pw.close();
            }
        }
    }
    if (!html) {
        return {
            success: false,
            error: errorMsg || `HTTP ${statusCode ?? 'ERR'}: Unable to retrieve page content`,
        };
    }
    // Extract content
    const structuredMeta = extractStructuredMetadata(html, finalUrl);
    const metadata = {
        title: structuredMeta.title,
        description: structuredMeta.description,
        canonical: structuredMeta.canonical,
        language: structuredMeta.language,
        author: structuredMeta.author,
        publishedTime: structuredMeta.publishedTime,
        modifiedTime: structuredMeta.modifiedTime,
        og: {
            title: structuredMeta.ogTitle,
            description: structuredMeta.ogDescription,
            image: structuredMeta.ogImage,
            type: structuredMeta.ogType,
            siteName: structuredMeta.ogSiteName,
        },
        twitter: {
            card: structuredMeta.twitterCard,
            title: structuredMeta.twitterTitle,
            description: structuredMeta.twitterDescription,
            image: structuredMeta.twitterImage,
        },
        schemaOrg: structuredMeta.jsonLd,
        statusCode,
        sourceURL: options.url,
        finalURL: finalUrl,
    };
    let markdown;
    let cleanHtml;
    if (onlyMainContent) {
        const main = extractMainContent(html, finalUrl);
        markdown = main.markdown;
        cleanHtml = main.cleanHtml;
    }
    else {
        markdown = htmlToMarkdown(html);
        cleanHtml = html;
    }
    let links;
    if (formats.includes('links')) {
        const pageEx = extractPage(html, finalUrl, origin, subdomainMode);
        links = [...new Set([...pageEx.internalLinks, ...pageEx.externalLinks])];
    }
    return {
        success: true,
        data: {
            markdown: formats.includes('markdown') ? markdown : undefined,
            html: formats.includes('html') ? cleanHtml : undefined,
            rawHtml: formats.includes('rawHtml') ? html : undefined,
            links,
            metadata: formats.includes('metadata') ? metadata : undefined,
        },
    };
}
/**
 * Fast website mapper discovering reachable URLs via XML sitemaps, robots.txt,
 * and page link extraction.
 */
export async function mapWebsite(options) {
    const norm = normalizeUrl(options.url);
    if (!norm) {
        return { success: false, error: 'Invalid URL provided', links: [] };
    }
    const limit = Math.min(Math.max(options.limit ?? 5000, 1), 50_000);
    const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    const origin = new URL(norm).origin;
    const subdomainMode = options.subdomainMode ?? 'apex_www';
    const discovered = new Set();
    // 1. Check robots.txt and sitemaps
    try {
        const robots = await fetchRobots(origin, userAgent);
        const sitemapsToTry = new Set(robots.sitemaps);
        sitemapsToTry.add(`${origin}/sitemap.xml`);
        for (const smUrl of sitemapsToTry) {
            if (discovered.size >= limit)
                break;
            const sitemapLinks = await fetchAndParseSitemap(smUrl, origin, userAgent);
            for (const u of sitemapLinks) {
                if (discovered.size >= limit)
                    break;
                discovered.add(u);
            }
        }
    }
    catch {
        // Continue if sitemap parse fails
    }
    // 2. Fetch seed page and extract links directly
    if (discovered.size < limit) {
        try {
            const pageRes = await httpFetch(norm, origin, userAgent, false, subdomainMode, true);
            if (pageRes.html) {
                const ex = extractPage(pageRes.html, pageRes.finalUrl || norm, origin, subdomainMode);
                for (const u of ex.internalLinks) {
                    if (discovered.size >= limit)
                        break;
                    discovered.add(u);
                }
            }
        }
        catch {
            // Continue
        }
    }
    let results = Array.from(discovered);
    if (options.search) {
        const q = options.search.toLowerCase();
        results = results.filter((u) => u.toLowerCase().includes(q));
    }
    results.sort();
    if (results.length > limit) {
        results = results.slice(0, limit);
    }
    return {
        success: true,
        links: results,
    };
}
