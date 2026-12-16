import * as cheerio from 'cheerio';
import { isAllowedScope, normalizeUrl } from './url.js';
function countWords(text) {
    const t = text.trim();
    return t ? t.split(/\s+/).length : 0;
}
function bodyText($) {
    const body = $('body').clone();
    body.find('script, style, noscript, template').remove();
    // Separate adjacent elements so "<p>a</p><p>b</p>" counts as two words, not one.
    body.find('*').each((_, el) => {
        $(el).append(' ');
    });
    return body.text();
}
export function extractPage(html, finalUrl, startOrigin, subdomainMode = 'apex_www') {
    const $ = cheerio.load(html);
    const title = $('head > title').first().text().trim() || $('title').first().text().trim() || null;
    const description = $('meta[name="description" i]').attr('content')?.trim() || null;
    const canonicalHref = $('link[rel="canonical" i]').attr('href')?.trim();
    const canonical = canonicalHref ? (normalizeUrl(canonicalHref, finalUrl) ?? canonicalHref) : null;
    const robots = $('meta[name="robots" i]').attr('content')?.trim() || null;
    const h1 = $('h1')
        .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
        .get()
        .filter(Boolean);
    const internal = new Set();
    const external = new Set();
    $('a[href]').each((_, el) => {
        const href = ($(el).attr('href') ?? '').trim();
        if (!href || href.startsWith('#'))
            return;
        const n = normalizeUrl(href, finalUrl);
        if (!n)
            return;
        (isAllowedScope(n, startOrigin, subdomainMode) ? internal : external).add(n);
    });
    return {
        title,
        description,
        canonical,
        robots,
        h1,
        wordCount: countWords(bodyText($)),
        internalLinks: [...internal],
        externalLinks: [...external],
    };
}
/** A thin document that depends on client-side JavaScript to populate its content. */
export function isLikelyJsShell(html) {
    const $ = cheerio.load(html);
    const words = countWords(bodyText($));
    const hasScripts = $('script[src], script[type="module"]').length > 0 || $('script').length > 1;
    const hasRoot = $('#root, #app, #__next, #__nuxt, #___gatsby, [data-reactroot], app-root').length > 0;
    const noscriptHint = /javascript/i.test($('noscript').text());
    const emptyRoot = $('#root:empty, #app:empty, [data-reactroot]:empty, #__next:empty').length > 0;
    if (emptyRoot && hasScripts)
        return true;
    if (words < 30) {
        return (hasScripts && hasRoot) || noscriptHint || (hasScripts && words < 5);
    }
    return false;
}
const CHALLENGE_TITLE_RE = /<title>\s*(just a moment\.\.\.|attention required|access denied|are you a robot|verify you are human|security check)\s*<\/title>/i;
const CHALLENGE_SIGNATURE_RE = /cf-chl|cf-challenge|challenge-platform|g-recaptcha|h-captcha|hcaptcha|cf-turnstile/i;
/** Detects a CAPTCHA / security challenge page. Reported, never bypassed. */
export function detectChallenge(html, status) {
    if (!html)
        return false;
    // 1. Explicit blocking HTTP status + challenge marker or title
    if (status === 403 || status === 429 || status === 503) {
        return CHALLENGE_SIGNATURE_RE.test(html) || CHALLENGE_TITLE_RE.test(html);
    }
    // 2. Interstitial challenge page disguised as 200 OK (e.g. Cloudflare waiting room)
    if (CHALLENGE_TITLE_RE.test(html)) {
        return true;
    }
    // 3. Explicit challenge element with thin/no content
    if (/id="challenge-running"|id="challenge-form"|class="cf-turnstile-wrapper"/i.test(html)) {
        const $ = cheerio.load(html);
        if (countWords(bodyText($)) < 30)
            return true;
    }
    return false;
}
export function computeExtractionQuality(html, wordCount, mainWords, hasTitle, hasDesc, hasH1) {
    const htmlBytes = Math.max(Buffer.byteLength(html, 'utf8'), 1);
    const $ = cheerio.load(html);
    const text = bodyText($);
    const textBytes = Buffer.byteLength(text, 'utf8');
    const textHtmlRatio = Math.round((textBytes / htmlBytes) * 1000) / 1000;
    let linkWords = 0;
    $('a').each((_, el) => {
        linkWords += countWords($(el).text());
    });
    const linkDensity = wordCount > 0 ? Math.round((linkWords / wordCount) * 1000) / 1000 : 0;
    const contentToNoiseRatio = wordCount > 0 ? Math.round((mainWords / wordCount) * 1000) / 1000 : 0;
    let structureScore = 0;
    if (hasTitle)
        structureScore += 25;
    if (hasDesc)
        structureScore += 25;
    if (hasH1)
        structureScore += 25;
    if ($('script[type="application/ld+json"]').length > 0)
        structureScore += 25;
    return {
        textHtmlRatio: Math.min(1, Math.max(0, textHtmlRatio)),
        linkDensity: Math.min(1, Math.max(0, linkDensity)),
        contentToNoiseRatio: Math.min(1, Math.max(0, contentToNoiseRatio)),
        structureScore,
    };
}
/**
 * Stage 11: Evaluates user-defined custom extraction rules (CSS/XPath/Attribute/Regex)
 * against HTML document and returns structured custom field mapping.
 */
export function extractCustomFields(html, rules) {
    const result = {};
    if (!html || !rules || rules.length === 0)
        return result;
    const $ = cheerio.load(html);
    for (const rule of rules) {
        if (!rule.name || !rule.selector)
            continue;
        try {
            const elements = $(rule.selector);
            if (elements.length === 0) {
                result[rule.name] = '';
                continue;
            }
            const extractedValues = [];
            elements.each((_, el) => {
                let val = '';
                if (rule.type === 'attribute') {
                    val = $(el).attr(rule.attribute || '') || '';
                }
                else if (rule.type === 'html') {
                    val = $(el).html() || '';
                }
                else {
                    val = $(el).text().trim();
                }
                if (rule.regex && val) {
                    try {
                        const re = new RegExp(rule.regex);
                        const m = val.match(re);
                        if (m) {
                            val = m[1] !== undefined ? m[1] : m[0];
                        }
                        else {
                            val = '';
                        }
                    }
                    catch { }
                }
                if (val)
                    extractedValues.push(val.trim());
            });
            if (extractedValues.length === 0) {
                result[rule.name] = '';
            }
            else if (extractedValues.length === 1) {
                result[rule.name] = extractedValues[0];
            }
            else {
                result[rule.name] = extractedValues;
            }
        }
        catch {
            result[rule.name] = '';
        }
    }
    return result;
}
