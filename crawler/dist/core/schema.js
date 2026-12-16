import * as cheerio from 'cheerio';
import { normalizeUrl } from './url.js';
/**
 * Extracts comprehensive structured metadata from HTML, including OpenGraph,
 * Twitter Cards, article attributes, and parsed JSON-LD schemas.
 */
export function extractStructuredMetadata(html, pageUrl) {
    const $ = cheerio.load(html);
    const title = $('head > title').first().text().trim() ||
        $('title').first().text().trim() ||
        $('meta[property="og:title" i]').attr('content')?.trim() ||
        null;
    const description = $('meta[name="description" i]').attr('content')?.trim() ||
        $('meta[property="og:description" i]').attr('content')?.trim() ||
        null;
    const canonicalHref = $('link[rel="canonical" i]').attr('href')?.trim();
    const canonical = canonicalHref ? normalizeUrl(canonicalHref, pageUrl) ?? canonicalHref : null;
    const language = $('html').attr('lang')?.trim() ||
        $('meta[http-equiv="content-language" i]').attr('content')?.trim() ||
        null;
    const author = $('meta[name="author" i]').attr('content')?.trim() ||
        $('[rel="author"]').first().text().trim() ||
        null;
    const publishedTime = $('meta[property="article:published_time" i]').attr('content')?.trim() ||
        $('meta[name="publication_date" i]').attr('content')?.trim() ||
        $('time[datetime]').first().attr('datetime')?.trim() ||
        null;
    const modifiedTime = $('meta[property="article:modified_time" i]').attr('content')?.trim() ||
        $('meta[name="last-modified" i]').attr('content')?.trim() ||
        null;
    const ogTitle = $('meta[property="og:title" i]').attr('content')?.trim() || null;
    const ogDescription = $('meta[property="og:description" i]').attr('content')?.trim() || null;
    const ogImage = $('meta[property="og:image" i]').attr('content')?.trim() || null;
    const ogType = $('meta[property="og:type" i]').attr('content')?.trim() || null;
    const ogSiteName = $('meta[property="og:site_name" i]').attr('content')?.trim() || null;
    const twitterCard = $('meta[name="twitter:card" i]').attr('content')?.trim() || null;
    const twitterTitle = $('meta[name="twitter:title" i]').attr('content')?.trim() || null;
    const twitterDescription = $('meta[name="twitter:description" i]').attr('content')?.trim() || null;
    const twitterImage = $('meta[name="twitter:image" i]').attr('content')?.trim() || null;
    // Extract JSON-LD blocks
    const jsonLd = [];
    $('script[type="application/ld+json"]').each((_, el) => {
        try {
            const raw = $(el).text().trim();
            if (!raw)
                return;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                for (const item of parsed) {
                    if (typeof item === 'object' && item !== null)
                        jsonLd.push(item);
                }
            }
            else if (typeof parsed === 'object' && parsed !== null) {
                if (Array.isArray(parsed['@graph'])) {
                    for (const item of parsed['@graph']) {
                        if (typeof item === 'object' && item !== null)
                            jsonLd.push(item);
                    }
                }
                else {
                    jsonLd.push(parsed);
                }
            }
        }
        catch {
            // Ignore invalid or malformed JSON-LD scripts
        }
    });
    return {
        title,
        description,
        canonical,
        language,
        author,
        publishedTime,
        modifiedTime,
        ogTitle,
        ogDescription,
        ogImage,
        ogType,
        ogSiteName,
        twitterCard,
        twitterTitle,
        twitterDescription,
        twitterImage,
        jsonLd,
    };
}
