import { gunzipSync } from 'node:zlib';
import * as cheerio from 'cheerio';
import { normalizeUrl, sameOrigin } from './url.js';
const SITEMAP_TIMEOUT_MS = 15_000;
const MAX_SITEMAP_DEPTH = 3;
const MAX_SITEMAP_URLS = 50_000;
/**
 * Fetch and parse an XML sitemap or sitemap index.
 * Follows nested sitemap indexes recursively up to MAX_SITEMAP_DEPTH.
 */
export async function fetchAndParseSitemap(sitemapUrl, startOrigin, userAgent, depth = 0, visited = new Set()) {
    if (depth > MAX_SITEMAP_DEPTH)
        return [];
    if (visited.has(sitemapUrl))
        return [];
    visited.add(sitemapUrl);
    const urls = [];
    try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), SITEMAP_TIMEOUT_MS);
        let res;
        try {
            res = await fetch(sitemapUrl, {
                signal: ctl.signal,
                headers: {
                    'user-agent': userAgent,
                    accept: 'application/xml,text/xml,application/xhtml+xml,text/plain,*/*',
                },
            });
        }
        finally {
            clearTimeout(timer);
        }
        if (!res.ok)
            return [];
        let text;
        const buf = Buffer.from(await res.arrayBuffer());
        if (sitemapUrl.endsWith('.gz') || buf.slice(0, 2).equals(Buffer.from([0x1f, 0x8b]))) {
            try {
                text = gunzipSync(buf).toString('utf-8');
            }
            catch {
                text = buf.toString('utf-8');
            }
        }
        else {
            text = buf.toString('utf-8');
        }
        const $ = cheerio.load(text, { xmlMode: true });
        // 1. Check for sitemap index (<sitemapindex><sitemap><loc>...</loc></sitemap></sitemapindex>)
        const nestedSitemaps = [];
        $('sitemapindex > sitemap > loc, sitemap > loc').each((_, el) => {
            const loc = $(el).text().trim();
            const n = normalizeUrl(loc);
            if (n && sameOrigin(n, startOrigin) && !visited.has(n)) {
                nestedSitemaps.push(n);
            }
        });
        if (nestedSitemaps.length > 0) {
            for (const nested of nestedSitemaps) {
                if (urls.length >= MAX_SITEMAP_URLS)
                    break;
                const subUrls = await fetchAndParseSitemap(nested, startOrigin, userAgent, depth + 1, visited);
                for (const u of subUrls) {
                    if (urls.length < MAX_SITEMAP_URLS)
                        urls.push(u);
                }
            }
            return urls;
        }
        // 2. Standard sitemap (<urlset><url><loc>...</loc></url></urlset>)
        $('urlset > url > loc, url > loc').each((_, el) => {
            const loc = $(el).text().trim();
            const n = normalizeUrl(loc);
            if (n && sameOrigin(n, startOrigin)) {
                if (urls.length < MAX_SITEMAP_URLS) {
                    urls.push(n);
                }
            }
        });
        return urls;
    }
    catch {
        return [];
    }
}
