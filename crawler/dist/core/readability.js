import * as cheerio from 'cheerio';
import { htmlToMarkdown } from './markdown.js';
import { extractStructuredMetadata } from './schema.js';
const NOISE_SELECTORS = [
    'nav',
    'header:not(article header)',
    'footer',
    'aside',
    '[role="navigation"]',
    '[role="banner"]',
    '[role="contentinfo"]',
    '[role="complementary"]',
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[aria-modal="true"]',
    '.cookie',
    '#cookie',
    '.cookies',
    '.consent',
    '#consent',
    '.gdpr',
    '.banner',
    '.modal',
    '.popup',
    '.newsletter',
    '.sidebar',
    '.advertisement',
    '.ads',
    '.ad',
    '.social-share',
    '.share-buttons',
    '#comments',
    '.comments',
    'script',
    'style',
    'noscript',
    'template',
    'iframe',
];
function countWords(str) {
    const t = str.trim();
    return t ? t.split(/\s+/).length : 0;
}
/**
 * Extracts the pure semantic body of a page, stripping headers, footers,
 * navbars, ads, cookie banners, and converting it to clean LLM-ready Markdown.
 */
export function extractMainContent(html, pageUrl) {
    const metadata = extractStructuredMetadata(html, pageUrl);
    const $ = cheerio.load(html);
    // Remove obvious noise across the whole document
    $(NOISE_SELECTORS.join(', ')).remove();
    // Candidate selection
    let candidate = null;
    // 1. Check for standard article or main container
    const article = $('article').first();
    if (article.length && countWords(article.text()) >= 50) {
        candidate = article;
    }
    if (!candidate) {
        const main = $('main, [role="main"]').first();
        if (main.length && countWords(main.text()) >= 50) {
            candidate = main;
        }
    }
    if (!candidate) {
        const content = $('.post-content, .article-content, .entry-content, #content, .content').first();
        if (content.length && countWords(content.text()) >= 50) {
            candidate = content;
        }
    }
    // 2. Fallback: Score containers by paragraph word count & link density
    if (!candidate) {
        let bestScore = -1;
        let bestEl = null;
        $('div, section').each((_, el) => {
            const $el = $(el);
            // Skip if contains nested big containers
            if ($el.find('div, section').length > 10)
                return;
            const pCount = $el.find('p').length;
            if (pCount === 0)
                return;
            const totalWords = countWords($el.text());
            if (totalWords < 30)
                return;
            // Link density penalty
            let linkWords = 0;
            $el.find('a').each((_, a) => {
                linkWords += countWords($(a).text());
            });
            const linkDensity = totalWords > 0 ? linkWords / totalWords : 1;
            if (linkDensity > 0.6)
                return; // Ignore link lists / menus
            const score = totalWords * (1 - linkDensity) + pCount * 10;
            if (score > bestScore) {
                bestScore = score;
                bestEl = $el;
            }
        });
        candidate = bestEl;
    }
    // Final fallback to <body>
    if (!candidate || !candidate.length) {
        candidate = $('body');
    }
    // Generate cleaned HTML and Markdown
    const cleanHtml = candidate.html()?.trim() || '';
    const textContent = candidate.text().replace(/\s+/g, ' ').trim();
    const markdown = htmlToMarkdown(cheerio.load(cleanHtml));
    const wordCount = countWords(textContent);
    const estTokens = Math.ceil(wordCount * 1.3);
    return {
        title: metadata.title,
        byline: metadata.author,
        cleanHtml,
        markdown,
        textContent,
        wordCount,
        estTokens,
        metadata,
    };
}
