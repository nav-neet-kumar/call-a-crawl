import * as cheerio from 'cheerio';
import { isAllowedScope, normalizeUrl } from './url.js';
const DOC_EXTENSIONS_RE = /\.(pdf|docx?|xlsx?|pptx?|csv|zip|gz|tar|rar|7z)$/i;
function resolveAssetUrl(raw, baseUrl) {
    const t = raw.trim();
    if (!t || t.startsWith('data:') || t.startsWith('blob:') || t.startsWith('javascript:')) {
        return null;
    }
    return normalizeUrl(t, baseUrl);
}
function parseDimension(val) {
    if (!val)
        return null;
    const num = parseInt(val, 10);
    return Number.isFinite(num) && num > 0 ? num : null;
}
export function extractAssets(html, finalUrl, startOrigin, subdomainMode = 'apex_www') {
    const $ = cheerio.load(html);
    const images = [];
    const seenImageUrls = new Set();
    $('img').each((_, el) => {
        const rawSrc = $(el).attr('src') || $(el).attr('data-src') || $(el).attr('data-lazy-src') || '';
        const resolved = resolveAssetUrl(rawSrc, finalUrl);
        if (!resolved || seenImageUrls.has(resolved))
            return;
        seenImageUrls.add(resolved);
        const altAttr = $(el).attr('alt');
        const alt = altAttr !== undefined ? altAttr.trim() : null; // null = attribute missing
        const width = parseDimension($(el).attr('width'));
        const height = parseDimension($(el).attr('height'));
        const loading = $(el).attr('loading')?.toLowerCase() || null;
        const srcset = $(el).attr('srcset')?.trim() || null;
        const isInternal = isAllowedScope(resolved, startOrigin, subdomainMode);
        images.push({
            pageUrl: finalUrl,
            assetType: 'image',
            url: resolved,
            alt,
            width,
            height,
            loading,
            isInternal,
            extra: srcset ? { srcset } : null,
        });
    });
    // Stylesheets
    const stylesheets = [];
    const seenStyles = new Set();
    $('link[rel*="stylesheet"][href]').each((_, el) => {
        const rawHref = $(el).attr('href') || '';
        const resolved = resolveAssetUrl(rawHref, finalUrl);
        if (!resolved || seenStyles.has(resolved))
            return;
        seenStyles.add(resolved);
        const media = $(el).attr('media')?.trim() || null;
        const isInternal = isAllowedScope(resolved, startOrigin, subdomainMode);
        stylesheets.push({
            pageUrl: finalUrl,
            assetType: 'stylesheet',
            url: resolved,
            alt: null,
            width: null,
            height: null,
            loading: null,
            isInternal,
            extra: media ? { media } : null,
        });
    });
    // Scripts
    const scripts = [];
    const seenScripts = new Set();
    $('script[src]').each((_, el) => {
        const rawSrc = $(el).attr('src') || '';
        const resolved = resolveAssetUrl(rawSrc, finalUrl);
        if (!resolved || seenScripts.has(resolved))
            return;
        seenScripts.add(resolved);
        const isAsync = $(el).attr('async') !== undefined;
        const isDefer = $(el).attr('defer') !== undefined;
        const type = $(el).attr('type')?.trim() || null;
        const isInternal = isAllowedScope(resolved, startOrigin, subdomainMode);
        scripts.push({
            pageUrl: finalUrl,
            assetType: 'script',
            url: resolved,
            alt: null,
            width: null,
            height: null,
            loading: null,
            isInternal,
            extra: { async: isAsync, defer: isDefer, type },
        });
    });
    // Fonts / Preloads
    const fonts = [];
    const seenFonts = new Set();
    $('link[rel="preload"][as="font"][href], link[href*=".woff"], link[href*=".woff2"]').each((_, el) => {
        const rawHref = $(el).attr('href') || '';
        const resolved = resolveAssetUrl(rawHref, finalUrl);
        if (!resolved || seenFonts.has(resolved))
            return;
        seenFonts.add(resolved);
        fonts.push({
            pageUrl: finalUrl,
            assetType: 'font',
            url: resolved,
            alt: null,
            width: null,
            height: null,
            loading: null,
            isInternal: isAllowedScope(resolved, startOrigin, subdomainMode),
            extra: null,
        });
    });
    // Detailed Links, Documents, and Forms
    const detailedLinks = [];
    const documents = [];
    const seenDocs = new Set();
    $('a[href]').each((_, el) => {
        const rawHref = ($(el).attr('href') ?? '').trim();
        if (!rawHref || rawHref.startsWith('#'))
            return;
        const resolved = resolveAssetUrl(rawHref, finalUrl);
        if (!resolved)
            return;
        let anchorText = $(el).text().replace(/\s+/g, ' ').trim();
        if (!anchorText) {
            const imgAlt = $(el).find('img').attr('alt')?.trim();
            if (imgAlt)
                anchorText = `[IMG: ${imgAlt}]`;
        }
        const rel = $(el).attr('rel')?.trim() || null;
        const target = $(el).attr('target')?.trim() || null;
        const isInternal = isAllowedScope(resolved, startOrigin, subdomainMode);
        detailedLinks.push({
            fromUrl: finalUrl,
            toUrl: resolved,
            internal: isInternal,
            anchorText: anchorText || null,
            rel,
            target,
        });
        // Check if it's a document/file download
        try {
            const parsedPath = new URL(resolved).pathname;
            const match = parsedPath.match(DOC_EXTENSIONS_RE);
            if (match && match[1] && !seenDocs.has(resolved)) {
                seenDocs.add(resolved);
                const ext = match[1].toLowerCase();
                const segments = parsedPath.split('/');
                const filename = decodeURIComponent(segments[segments.length - 1] || `file.${ext}`);
                documents.push({
                    pageUrl: finalUrl,
                    assetType: 'document',
                    url: resolved,
                    alt: anchorText || null,
                    width: null,
                    height: null,
                    loading: null,
                    isInternal,
                    extra: { filename, fileExtension: ext },
                });
            }
        }
        catch { }
    });
    // Forms
    const forms = [];
    $('form').each((_, el) => {
        const rawAction = $(el).attr('action') || '';
        const action = rawAction ? (resolveAssetUrl(rawAction, finalUrl) || finalUrl) : finalUrl;
        const method = ($(el).attr('method') || 'GET').toUpperCase();
        const formId = $(el).attr('id')?.trim() || null;
        const formName = $(el).attr('name')?.trim() || null;
        const fields = [];
        let hasCsrf = false;
        $(el)
            .find('input, select, textarea')
            .each((_, fieldEl) => {
            const tagName = fieldEl.tagName.toLowerCase();
            const name = $(fieldEl).attr('name')?.trim() || $(fieldEl).attr('id')?.trim() || '';
            const type = tagName === 'input' ? ($(fieldEl).attr('type')?.toLowerCase() || 'text') : tagName;
            const required = $(fieldEl).is('[required]');
            const value = $(fieldEl).val() ? String($(fieldEl).val()).slice(0, 100) : undefined;
            if (name) {
                fields.push({ name, type, required, value });
                if (/csrf|_token|authenticity_token|xsrf|anticirgery/i.test(name)) {
                    hasCsrf = true;
                }
            }
        });
        forms.push({
            pageUrl: finalUrl,
            action,
            method,
            formId,
            name: formName,
            fields,
            hasCsrf,
        });
    });
    const missingAltCount = images.filter((img) => img.alt === null).length;
    return {
        images,
        scripts,
        stylesheets,
        fonts,
        documents,
        forms,
        detailedLinks,
        counters: {
            totalImages: images.length,
            missingAlt: missingAltCount,
            totalScripts: scripts.length,
            totalStylesheets: stylesheets.length,
            totalDocuments: documents.length,
            totalForms: forms.length,
        },
    };
}
