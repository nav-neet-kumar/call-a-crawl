import { workbook } from './xlsx.js';
import { randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { GraphDataService } from './graph.js';
import { generateHtmlReport } from './report.js';
import { normalizeUrl } from './url.js';
export const CSV_COLUMNS = [
    'url',
    'finalUrl',
    'statusCode',
    'contentType',
    'title',
    'description',
    'canonical',
    'robots',
    'h1',
    'wordCount',
    'internalLinks',
    'externalLinks',
    'depth',
    'fetchMethod',
    'fallbackReason',
    'outcome',
    'error',
    'durationMs',
    'crawledAt',
    'attempts',
    'customFields',
];
function csvCell(v) {
    let s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formula injection from crawled content.
    if (/^[=+@\t\r]/.test(s))
        s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function pagesToCsv(pages) {
    const rows = [CSV_COLUMNS.join(',')];
    for (const p of pages) {
        const flat = {
            ...p,
            h1: p.h1.join(' | '),
            attempts: p.attempts.map((a) => `${a.method}:${a.outcome}:${a.status ?? '-'}`).join(' | '),
            customFields: p.customFields && Object.keys(p.customFields).length > 0 ? JSON.stringify(p.customFields) : '',
        };
        rows.push(CSV_COLUMNS.map((c) => csvCell(flat[c])).join(','));
    }
    return rows.join('\r\n') + '\r\n';
}
export function pagesToJsonl(pages) {
    return pages.map((p) => JSON.stringify(p)).join('\n') + (pages.length ? '\n' : '');
}
export function pagesToMarkdownBundle(pages) {
    const valid = pages.filter((p) => p.markdown && p.markdown.trim().length > 0);
    return valid
        .map((p) => {
        const frontmatter = [
            '---',
            `url: ${JSON.stringify(p.url)}`,
            `finalUrl: ${JSON.stringify(p.finalUrl || p.url)}`,
            `title: ${JSON.stringify(p.title || '')}`,
            `description: ${JSON.stringify(p.description || '')}`,
            `statusCode: ${p.statusCode ?? 0}`,
            `depth: ${p.depth}`,
            `wordCount: ${p.wordCount}`,
            `crawledAt: ${JSON.stringify(p.crawledAt)}`,
            '---',
        ].join('\n');
        return `${frontmatter}\n\n${p.markdown.trim()}\n`;
    })
        .join('\n\n---\n\n');
}
function xmlEscape(v) {
    if (v === null || v === undefined)
        return '';
    return String(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
export function pagesToExcelXml(pages) {
    const headerCols = [
        { title: 'URL', width: 320 },
        { title: 'Status', width: 60 },
        { title: 'Outcome', width: 90 },
        { title: 'Method', width: 80 },
        { title: 'Title', width: 240 },
        { title: 'Word Count', width: 80 },
        { title: 'Inlinks', width: 60 },
        { title: 'Outlinks', width: 60 },
        { title: 'Depth', width: 50 },
        { title: 'Latency (ms)', width: 80 },
        { title: 'Canonical', width: 220 },
        { title: 'Description', width: 260 },
        { title: 'H1 Heading', width: 200 },
        { title: 'Fallback Reason', width: 120 },
        { title: 'Redirect Chain', width: 200 },
        { title: 'Content Hash', width: 120 },
    ];
    const colTags = headerCols.map((c) => `<Column ss:Width="${c.width}"/>`).join('\n   ');
    const headerCells = headerCols
        .map((c) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(c.title)}</Data></Cell>`)
        .join('');
    const rowTags = pages.map((p) => {
        const statusStyle = (p.statusCode ?? 0) >= 400 ? 'StatusErr' : (p.statusCode ?? 0) >= 300 ? 'StatusWarn' : 'StatusOK';
        const redirectStr = (p.redirectChain || []).map((r) => `${r.url} [${r.status}]`).join(' -> ');
        return `   <Row>
    <Cell><Data ss:Type="String">${xmlEscape(p.url)}</Data></Cell>
    <Cell ss:StyleID="${statusStyle}"><Data ss:Type="Number">${p.statusCode ?? 0}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(p.outcome)}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(p.fetchMethod)}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(p.title || '')}</Data></Cell>
    <Cell><Data ss:Type="Number">${p.wordCount || 0}</Data></Cell>
    <Cell><Data ss:Type="Number">${p.internalLinks || 0}</Data></Cell>
    <Cell><Data ss:Type="Number">${p.externalLinks || 0}</Data></Cell>
    <Cell><Data ss:Type="Number">${p.depth || 0}</Data></Cell>
    <Cell><Data ss:Type="Number">${p.durationMs || 0}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(p.canonical || '')}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(p.description || '')}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape((p.h1 || []).join(' | '))}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(p.fallbackReason || '')}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(redirectStr)}</Data></Cell>
    <Cell><Data ss:Type="String">${xmlEscape(p.contentHash || '')}</Data></Cell>
   </Row>`;
    }).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office">
  <Author>Call-a-Crawl by Webline Cloud · Created by Navneet Kumar (https://whoisnavneet.com)</Author>
  <Created>${new Date().toISOString()}</Created>
 </DocumentProperties>
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Borders/>
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#1B1F24"/>
  </Style>
  <Style ss:ID="Header">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
   </Borders>
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#FFFFFF" ss:Bold="1"/>
   <Interior ss:Color="#2F6FED" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="StatusOK">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#1A7F4B" ss:Bold="1"/>
  </Style>
  <Style ss:ID="StatusWarn">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#B54708" ss:Bold="1"/>
  </Style>
  <Style ss:ID="StatusErr">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#C0362C" ss:Bold="1"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Call-a-Crawl Export">
  <Table>
   ${colTags}
   <Row ss:StyleID="Header">
    ${headerCells}
   </Row>
${rowTags}
  </Table>
 </Worksheet>
</Workbook>`;
}
export function buildBundle(store, crawlId) {
    const crawl = store.getCrawl(crawlId);
    if (!crawl)
        throw new Error('Crawl not found');
    const assetData = store.queryAssets(crawlId, { limit: 1_000_000 });
    const forms = store.queryForms(crawlId);
    return {
        format: 'wcrawl',
        version: 1,
        exportedAt: new Date().toISOString(),
        crawl: { id: crawl.id, options: crawl.options, state: crawl.state, createdAt: crawl.createdAt },
        pages: store.allPages(crawlId),
        links: store.allLinks(crawlId),
        queue: store.allQueue(crawlId),
        logs: store.allLogs(crawlId).map(({ ts, level, message }) => ({ ts, level, message })),
        assets: assetData.assets,
        forms,
    };
}
export function exportCrawl(store, crawlId, format) {
    switch (format) {
        case 'json':
            return {
                body: JSON.stringify({ generator: 'Call-a-Crawl by Webline Cloud · Created by Navneet Kumar (https://whoisnavneet.com)', crawl: store.getCrawl(crawlId), pages: store.allPages(crawlId) }, null, 2),
                contentType: 'application/json',
                extension: 'json',
            };
        case 'csv':
            return { body: pagesToCsv(store.allPages(crawlId)), contentType: 'text/csv; charset=utf-8', extension: 'csv' };
        case 'jsonl':
            return { body: pagesToJsonl(store.allPages(crawlId)), contentType: 'application/x-ndjson', extension: 'jsonl' };
        case 'wcrawl':
            return {
                body: gzipSync(Buffer.from(JSON.stringify(buildBundle(store, crawlId)))),
                contentType: 'application/octet-stream',
                extension: 'wcrawl',
            };
        case 'markdown':
            return {
                body: pagesToMarkdownBundle(store.allPages(crawlId)),
                contentType: 'text/markdown; charset=utf-8',
                extension: 'md',
            };
        case 'xlsx':
            return {
                body: workbook(pagesToExcelXml(store.allPages(crawlId))),
                contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                extension: 'xlsx',
            };
        case 'full-xlsx':
            return {
                body: workbook(fullCrawlToExcelXml(store, crawlId)),
                contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                extension: 'xlsx',
            };
        case 'assets-csv': {
            const q = store.queryAssets(crawlId, { limit: 1_000_000 });
            return { body: assetsToCsv(q.assets), contentType: 'text/csv; charset=utf-8', extension: 'csv' };
        }
        case 'assets-xlsx': {
            const q = store.queryAssets(crawlId, { limit: 1_000_000 });
            return { body: workbook(assetsToExcelXml(q.assets)), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' };
        }
        case 'audit-csv': {
            const findings = store.getAuditFindings(crawlId);
            return { body: auditToCsv(findings), contentType: 'text/csv; charset=utf-8', extension: 'csv' };
        }
        case 'audit-xlsx': {
            const findings = store.getAuditFindings(crawlId);
            return { body: workbook(auditToExcelXml(findings)), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' };
        }
        case 'graphml': {
            const graphService = new GraphDataService(store);
            const graph = graphService.buildInternalLinkGraph(crawlId);
            return { body: graphService.exportGraphML(graph), contentType: 'application/xml; charset=utf-8', extension: 'graphml' };
        }
        case 'gexf': {
            const graphService = new GraphDataService(store);
            const graph = graphService.buildInternalLinkGraph(crawlId);
            return { body: graphService.exportGEXF(graph), contentType: 'application/xml; charset=utf-8', extension: 'gexf' };
        }
        case 'cytoscape': {
            const graphService = new GraphDataService(store);
            const graph = graphService.buildInternalLinkGraph(crawlId);
            return { body: JSON.stringify(graphService.exportCytoscapeJson(graph), null, 2), contentType: 'application/json', extension: 'json' };
        }
        case 'pdf': {
            return { body: generateHtmlReport(store, crawlId), contentType: 'text/html; charset=utf-8', extension: 'html' };
        }
    }
}
export const ASSET_CSV_COLUMNS = [
    'assetType',
    'pageUrl',
    'url',
    'alt',
    'width',
    'height',
    'loading',
    'isInternal',
    'extra',
];
export function assetsToCsv(assets) {
    const rows = [ASSET_CSV_COLUMNS.join(',')];
    for (const a of assets) {
        const flat = {
            ...a,
            isInternal: a.isInternal ? 'internal' : 'external',
            extra: a.extra ? JSON.stringify(a.extra) : '',
        };
        rows.push(ASSET_CSV_COLUMNS.map((c) => csvCell(flat[c])).join(','));
    }
    return rows.join('\r\n') + '\r\n';
}
export function assetsToExcelXml(assets) {
    const rows = [];
    const headers = ['Type', 'Page URL', 'Asset URL', 'Alt Text', 'Width', 'Height', 'Loading', 'Scope', 'Extra Details'];
    const headerCells = headers
        .map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
        .join('');
    rows.push(`<Row ss:AutoFitHeight="1">${headerCells}</Row>`);
    for (const a of assets) {
        const isMissingAlt = a.assetType === 'image' && (!a.alt || a.alt.trim() === '');
        const altStyle = isMissingAlt ? ' ss:StyleID="WarnCell"' : '';
        const cells = [
            `<Cell><Data ss:Type="String">${xmlEscape(a.assetType)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(a.pageUrl)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(a.url)}</Data></Cell>`,
            `<Cell${altStyle}><Data ss:Type="String">${xmlEscape(a.alt ?? (a.assetType === 'image' ? '[MISSING ALT]' : ''))}</Data></Cell>`,
            `<Cell><Data ss:Type="${a.width ? 'Number' : 'String'}">${xmlEscape(a.width ?? '')}</Data></Cell>`,
            `<Cell><Data ss:Type="${a.height ? 'Number' : 'String'}">${xmlEscape(a.height ?? '')}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(a.loading ?? '')}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${a.isInternal ? 'Internal' : 'External'}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(a.extra ? JSON.stringify(a.extra) : '')}</Data></Cell>`,
        ].join('');
        rows.push(`<Row>${cells}</Row>`);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#1E293B"/>
  </Style>
  <Style ss:ID="Header">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="WarnCell">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#DC2626"/>
   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Asset Inventory">
  <Table ss:DefaultColumnWidth="120" ss:DefaultRowHeight="20">
   <Column ss:Width="70"/>
   <Column ss:Width="250"/>
   <Column ss:Width="300"/>
   <Column ss:Width="200"/>
   <Column ss:Width="60"/>
   <Column ss:Width="60"/>
   <Column ss:Width="70"/>
   <Column ss:Width="70"/>
   <Column ss:Width="250"/>
   ${rows.join('\n   ')}
  </Table>
 </Worksheet>
</Workbook>`;
}
export const AUDIT_CSV_COLUMNS = [
    'targetUrl',
    'issueId',
    'category',
    'severity',
    'confidence',
    'evidence',
    'recommendation',
    'createdAt',
];
export function auditToCsv(findings) {
    const rows = [AUDIT_CSV_COLUMNS.join(',')];
    for (const f of findings) {
        const flat = {
            ...f,
            evidence: JSON.stringify(f.evidence ?? {}),
        };
        rows.push(AUDIT_CSV_COLUMNS.map((c) => csvCell(flat[c])).join(','));
    }
    return rows.join('\r\n') + '\r\n';
}
export function auditToExcelXml(findings) {
    const headers = ['URL', 'Issue ID', 'Category', 'Severity', 'Confidence', 'Evidence', 'Recommendation', 'Created At'];
    const headerCells = headers
        .map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
        .join('');
    const rows = [`<Row ss:AutoFitHeight="1">${headerCells}</Row>`];
    for (const f of findings) {
        let style = '';
        if (f.severity === 'critical')
            style = ' ss:StyleID="CritCell"';
        else if (f.severity === 'high')
            style = ' ss:StyleID="HighCell"';
        else if (f.severity === 'medium')
            style = ' ss:StyleID="MedCell"';
        const cells = [
            `<Cell><Data ss:Type="String">${xmlEscape(f.targetUrl)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(f.issueId)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(f.category)}</Data></Cell>`,
            `<Cell${style}><Data ss:Type="String">${xmlEscape(f.severity.toUpperCase())}</Data></Cell>`,
            `<Cell><Data ss:Type="Number">${f.confidence}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(JSON.stringify(f.evidence ?? {}))}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(f.recommendation)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(f.createdAt)}</Data></Cell>`,
        ].join('');
        rows.push(`<Row ss:AutoFitHeight="1">${cells}</Row>`);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#1E293B"/>
  </Style>
  <Style ss:ID="Header">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="CritCell">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#991B1B"/>
   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="HighCell">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#C2410C"/>
   <Interior ss:Color="#FFEDD5" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="MedCell">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#854D0E"/>
   <Interior ss:Color="#FEF9C3" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Technical SEO Audit">
  <Table ss:DefaultColumnWidth="120" ss:DefaultRowHeight="20">
   <Column ss:Width="250"/>
   <Column ss:Width="160"/>
   <Column ss:Width="100"/>
   <Column ss:Width="80"/>
   <Column ss:Width="80"/>
   <Column ss:Width="200"/>
   <Column ss:Width="300"/>
   <Column ss:Width="140"/>
   ${rows.join('\n   ')}
  </Table>
 </Worksheet>
</Workbook>`;
}
export function fullCrawlToExcelXml(store, crawlId) {
    const findings = store.getAuditFindings(crawlId);
    const pages = store.allPages(crawlId);
    const assetData = store.queryAssets(crawlId, { limit: 1_000_000 });
    const links = store.allLinks(crawlId);
    // 1. Audit Findings Sheet
    const auditHeaders = ['URL', 'Issue ID', 'Category', 'Severity', 'Confidence', 'Evidence', 'Recommendation'];
    const auditHeaderCells = auditHeaders.map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join('');
    const auditRows = [`<Row ss:AutoFitHeight="1">${auditHeaderCells}</Row>`];
    for (const f of findings) {
        let style = '';
        if (f.severity === 'critical')
            style = ' ss:StyleID="CritCell"';
        else if (f.severity === 'high')
            style = ' ss:StyleID="HighCell"';
        else if (f.severity === 'medium')
            style = ' ss:StyleID="MedCell"';
        auditRows.push(`<Row ss:AutoFitHeight="1">
      <Cell><Data ss:Type="String">${xmlEscape(f.targetUrl)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(f.issueId)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(f.category)}</Data></Cell>
      <Cell${style}><Data ss:Type="String">${xmlEscape(f.severity.toUpperCase())}</Data></Cell>
      <Cell><Data ss:Type="Number">${f.confidence}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(JSON.stringify(f.evidence ?? {}))}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(f.recommendation)}</Data></Cell>
    </Row>`);
    }
    if (findings.length === 0) {
        auditRows.push(`<Row><Cell><Data ss:Type="String">No technical SEO issues found!</Data></Cell></Row>`);
    }
    // 2. Pages Inventory Sheet
    const pageHeaders = ['URL', 'Status', 'Outcome', 'Method', 'Title', 'Word Count', 'Inlinks', 'Outlinks', 'Depth', 'Latency (ms)', 'Canonical', 'Description', 'H1', 'Custom Fields'];
    const pageHeaderCells = pageHeaders.map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join('');
    const pageRows = [`<Row ss:AutoFitHeight="1">${pageHeaderCells}</Row>`];
    for (const p of pages) {
        const statusStyle = (p.statusCode ?? 0) >= 400 ? 'StatusErr' : (p.statusCode ?? 0) >= 300 ? 'StatusWarn' : 'StatusOK';
        const cFieldsStr = p.customFields && Object.keys(p.customFields).length > 0 ? JSON.stringify(p.customFields) : '';
        pageRows.push(`<Row>
      <Cell><Data ss:Type="String">${xmlEscape(p.url)}</Data></Cell>
      <Cell ss:StyleID="${statusStyle}"><Data ss:Type="Number">${p.statusCode ?? 0}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(p.outcome)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(p.fetchMethod)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(p.title || '')}</Data></Cell>
      <Cell><Data ss:Type="Number">${p.wordCount || 0}</Data></Cell>
      <Cell><Data ss:Type="Number">${p.internalLinks || 0}</Data></Cell>
      <Cell><Data ss:Type="Number">${p.externalLinks || 0}</Data></Cell>
      <Cell><Data ss:Type="Number">${p.depth || 0}</Data></Cell>
      <Cell><Data ss:Type="Number">${p.durationMs || 0}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(p.canonical || '')}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(p.description || '')}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape((p.h1 || []).join(' | '))}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(cFieldsStr)}</Data></Cell>
    </Row>`);
    }
    // 3. Discovered Assets Sheet
    const assetHeaders = ['Type', 'Page URL', 'Asset URL', 'Alt Text', 'Width', 'Height', 'Scope'];
    const assetHeaderCells = assetHeaders.map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join('');
    const assetRows = [`<Row ss:AutoFitHeight="1">${assetHeaderCells}</Row>`];
    for (const a of assetData.assets) {
        assetRows.push(`<Row>
      <Cell><Data ss:Type="String">${xmlEscape(a.assetType)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(a.pageUrl)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(a.url)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(a.alt || '')}</Data></Cell>
      <Cell><Data ss:Type="Number">${a.width || 0}</Data></Cell>
      <Cell><Data ss:Type="Number">${a.height || 0}</Data></Cell>
      <Cell><Data ss:Type="String">${a.isInternal ? 'Internal' : 'External'}</Data></Cell>
    </Row>`);
    }
    // 4. Discovered Links Sheet
    const linkHeaders = ['From URL', 'To URL', 'Scope'];
    const linkHeaderCells = linkHeaders.map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join('');
    const linkRows = [`<Row ss:AutoFitHeight="1">${linkHeaderCells}</Row>`];
    for (const l of links) {
        linkRows.push(`<Row>
      <Cell><Data ss:Type="String">${xmlEscape(l.from)}</Data></Cell>
      <Cell><Data ss:Type="String">${xmlEscape(l.to)}</Data></Cell>
      <Cell><Data ss:Type="String">${l.internal ? 'Internal' : 'External'}</Data></Cell>
    </Row>`);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office">
  <Author>Call-a-Crawl by Webline Cloud · Created by Navneet Kumar (https://whoisnavneet.com)</Author>
  <Created>${new Date().toISOString()}</Created>
 </DocumentProperties>
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#1E293B"/>
  </Style>
  <Style ss:ID="Header">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="StatusOK">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#1A7F4B" ss:Bold="1"/>
  </Style>
  <Style ss:ID="StatusWarn">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#B54708" ss:Bold="1"/>
  </Style>
  <Style ss:ID="StatusErr">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#C0362C" ss:Bold="1"/>
  </Style>
  <Style ss:ID="CritCell">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#991B1B"/>
   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="HighCell">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#C2410C"/>
   <Interior ss:Color="#FFEDD5" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="MedCell">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#854D0E"/>
   <Interior ss:Color="#FEF9C3" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Technical SEO Audit">
  <Table ss:DefaultColumnWidth="140" ss:DefaultRowHeight="20">
   <Column ss:Width="260"/>
   <Column ss:Width="160"/>
   <Column ss:Width="110"/>
   <Column ss:Width="90"/>
   <Column ss:Width="80"/>
   <Column ss:Width="220"/>
   <Column ss:Width="320"/>
   ${auditRows.join('\n   ')}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Pages Inventory">
  <Table ss:DefaultColumnWidth="120" ss:DefaultRowHeight="20">
   <Column ss:Width="300"/>
   <Column ss:Width="60"/>
   <Column ss:Width="80"/>
   <Column ss:Width="70"/>
   <Column ss:Width="220"/>
   <Column ss:Width="75"/>
   <Column ss:Width="60"/>
   <Column ss:Width="60"/>
   <Column ss:Width="50"/>
   <Column ss:Width="75"/>
   <Column ss:Width="200"/>
   <Column ss:Width="220"/>
   <Column ss:Width="180"/>
   <Column ss:Width="200"/>
   ${pageRows.join('\n   ')}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Discovered Assets">
  <Table ss:DefaultColumnWidth="120" ss:DefaultRowHeight="20">
   <Column ss:Width="90"/>
   <Column ss:Width="260"/>
   <Column ss:Width="300"/>
   <Column ss:Width="180"/>
   <Column ss:Width="60"/>
   <Column ss:Width="60"/>
   <Column ss:Width="80"/>
   ${assetRows.join('\n   ')}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Internal Links">
  <Table ss:DefaultColumnWidth="120" ss:DefaultRowHeight="20">
   <Column ss:Width="280"/>
   <Column ss:Width="280"/>
   <Column ss:Width="80"/>
   ${linkRows.join('\n   ')}
  </Table>
 </Worksheet>
</Workbook>`;
}
/** Import a .wcrawl bundle as a new crawl. Unfinished queue items stay pending, so it can be resumed. */
export function importBundle(store, data) {
    let bundle;
    try {
        const raw = data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data;
        bundle = JSON.parse(raw.toString('utf8'));
    }
    catch {
        throw new Error('Not a valid .wcrawl file');
    }
    if (bundle.format !== 'wcrawl' || bundle.version !== 1 || !bundle.crawl?.options?.startUrl) {
        throw new Error('Unsupported or corrupt .wcrawl bundle');
    }
    const startUrl = normalizeUrl(bundle.crawl.options.startUrl);
    if (!startUrl)
        throw new Error('Bundle has an invalid start URL');
    const id = store.getCrawl(bundle.crawl.id) ? randomUUID() : bundle.crawl.id;
    const hasPending = bundle.queue.some((q) => q.status !== 'done');
    const options = { ...bundle.crawl.options, startUrl, allowPrivateNetwork: false };
    store.transaction(() => {
        store.createCrawl(id, options, hasPending ? 'stopped' : 'completed');
        for (const q of bundle.queue)
            store.enqueue(id, q.url, q.depth, Number.MAX_SAFE_INTEGER);
        for (const q of bundle.queue)
            if (q.status === 'done')
                store.markDone(id, q.url);
        for (const p of bundle.pages)
            store.savePage(id, p);
        const byFrom = new Map();
        for (const l of bundle.links) {
            const g = byFrom.get(l.from) ?? { i: [], e: [] };
            (l.internal ? g.i : g.e).push(l.to);
            byFrom.set(l.from, g);
        }
        for (const [from, g] of byFrom)
            store.addLinks(id, from, g.i, g.e);
        if ((bundle.assets && bundle.assets.length > 0) || (bundle.forms && bundle.forms.length > 0)) {
            store.restoreAssetsAndForms(id, bundle.assets, bundle.forms);
        }
        store.log(id, 'info', `Imported from .wcrawl bundle (original id ${bundle.crawl.id}) with ${bundle.assets?.length ?? 0} assets and ${bundle.forms?.length ?? 0} forms`);
    });
    return id;
}
/** Parse a plain-text or CSV URL list: one URL per line (first CSV column), # comments ignored. */
export function parseUrlList(text) {
    const out = [];
    for (const line of text.split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t.startsWith('#'))
            continue;
        const first = (t.split(',')[0] ?? '').trim().replace(/^"|"$/g, '');
        if (/^https?:\/\//i.test(first))
            out.push(first);
    }
    return out;
}
