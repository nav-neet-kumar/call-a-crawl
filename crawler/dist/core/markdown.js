import * as cheerio from 'cheerio';
/**
 * High-performance, lightweight HTML to GitHub-Flavored Markdown synthesizer.
 * Operates directly on Cheerio DOM AST with zero external C++ dependencies.
 */
export function htmlToMarkdown(htmlOrCheerio) {
    const $ = typeof htmlOrCheerio === 'string' ? cheerio.load(htmlOrCheerio) : htmlOrCheerio;
    // Clean scripts, styles, noscript, svg, and invisible elements first
    $('script, style, noscript, template, svg, iframe, canvas').remove();
    const lines = [];
    function cleanText(text) {
        return text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ');
    }
    function serializeNode(node, indent = '') {
        if (node.type === 'text') {
            return node.data || '';
        }
        if (node.type !== 'tag') {
            return '';
        }
        const el = node;
        const tagName = el.tagName.toLowerCase();
        // Inline elements
        if (tagName === 'strong' || tagName === 'b') {
            const inner = serializeChildren(el, indent).trim();
            return inner ? `**${inner}**` : '';
        }
        if (tagName === 'em' || tagName === 'i') {
            const inner = serializeChildren(el, indent).trim();
            return inner ? `*${inner}*` : '';
        }
        if (tagName === 'del' || tagName === 's' || tagName === 'strike') {
            const inner = serializeChildren(el, indent).trim();
            return inner ? `~~${inner}~~` : '';
        }
        if (tagName === 'code') {
            // If parent is pre, handled by pre block
            if (el.parent && el.parent.tagName?.toLowerCase() === 'pre') {
                return serializeChildren(el, indent);
            }
            const code = $(el).text();
            return code ? `\`${code.replace(/`/g, '\\`')}\`` : '';
        }
        if (tagName === 'a') {
            const href = $(el).attr('href')?.trim();
            const text = cleanText(serializeChildren(el, indent)).trim();
            if (!href || !text || href.startsWith('javascript:'))
                return text;
            return `[${text}](${href})`;
        }
        if (tagName === 'img') {
            const src = $(el).attr('src')?.trim();
            const alt = $(el).attr('alt')?.trim() || '';
            if (!src || src.startsWith('data:'))
                return '';
            return `![${alt}](${src})`;
        }
        if (tagName === 'br') {
            return '\n';
        }
        if (tagName === 'hr') {
            return '\n\n---\n\n';
        }
        // Headings
        if (/^h[1-6]$/.test(tagName)) {
            const level = Number(tagName[1]);
            const prefix = '#'.repeat(level);
            const text = cleanText($(el).text()).trim();
            return text ? `\n\n${prefix} ${text}\n\n` : '';
        }
        // Paragraph
        if (tagName === 'p') {
            const text = serializeChildren(el, indent).trim();
            return text ? `\n\n${text}\n\n` : '';
        }
        // Blockquote
        if (tagName === 'blockquote') {
            const inner = serializeChildren(el, indent).trim();
            if (!inner)
                return '';
            const quoted = inner
                .split('\n')
                .map((l) => `> ${l}`)
                .join('\n');
            return `\n\n${quoted}\n\n`;
        }
        // Code block
        if (tagName === 'pre') {
            const codeEl = $(el).find('code');
            const langClass = (codeEl.attr('class') || $(el).attr('class') || '').match(/language-([a-z0-9_-]+)/i);
            const lang = langClass ? langClass[1] : '';
            const rawCode = $(el).text();
            return `\n\n\`\`\`${lang}\n${rawCode.trim()}\n\`\`\`\n\n`;
        }
        // Lists
        if (tagName === 'ul' || tagName === 'ol') {
            const isOrdered = tagName === 'ol';
            const items = [];
            let idx = 1;
            $(el)
                .children('li')
                .each((_, li) => {
                const prefix = isOrdered ? `${idx++}. ` : '* ';
                const liText = serializeChildren(li, indent + '  ').trim();
                if (liText) {
                    items.push(`${indent}${prefix}${liText}`);
                }
            });
            return items.length ? `\n\n${items.join('\n')}\n\n` : '';
        }
        // Tables
        if (tagName === 'table') {
            return renderTable($, el);
        }
        // Divs, sections, articles, default block wrappers
        const isBlock = ['div', 'section', 'article', 'main', 'header', 'footer', 'aside'].includes(tagName);
        const inner = serializeChildren(el, indent);
        return isBlock ? `\n${inner}\n` : inner;
    }
    function serializeChildren(el, indent) {
        let out = '';
        for (const child of el.children || []) {
            out += serializeNode(child, indent);
        }
        return out;
    }
    function renderTable($, tableEl) {
        const rows = [];
        $(tableEl)
            .find('tr')
            .each((_, tr) => {
            const row = [];
            $(tr)
                .find('th, td')
                .each((_, cell) => {
                const cellText = cleanText($(cell).text()).replace(/\|/g, '\\|').trim();
                row.push(cellText);
            });
            if (row.length)
                rows.push(row);
        });
        if (!rows.length)
            return '';
        // Normalize column width across rows
        const colCount = Math.max(...rows.map((r) => r.length));
        const paddedRows = rows.map((r) => {
            while (r.length < colCount)
                r.push('');
            return r;
        });
        const header = paddedRows[0];
        const separator = Array(colCount).fill('---');
        const dataRows = paddedRows.slice(1);
        const mdLines = [
            `| ${header.join(' | ')} |`,
            `| ${separator.join(' | ')} |`,
            ...dataRows.map((r) => `| ${r.join(' | ')} |`),
        ];
        return `\n\n${mdLines.join('\n')}\n\n`;
    }
    const root = $('body').length ? $('body')[0] : $.root()[0];
    const rawMarkdown = serializeNode(root);
    // Normalize excessive newlines and whitespace
    return rawMarkdown
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
