import { chromium } from 'playwright';
import { GraphDataService } from './graph.js';
function escapeHtml(str) {
    if (!str)
        return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
/**
 * Generates an executive, printable HTML audit & crawl report.
 */
export function generateHtmlReport(store, crawlId) {
    const crawl = store.getCrawl(crawlId);
    if (!crawl)
        throw new Error(`Crawl not found: ${crawlId}`);
    const counters = store.counters(crawlId);
    const auditSummary = store.getAuditSummary(crawlId);
    const findings = store.getAuditFindings(crawlId, {});
    const graphService = new GraphDataService(store);
    const graph = graphService.buildInternalLinkGraph(crawlId);
    const orphans = graphService.getOrphanReport(crawlId);
    const brokenClusters = graphService.getBrokenLinkClusters(crawlId);
    const pages = store.allPages(crawlId);
    // Top pages by PageRank
    const topPages = [...graph.nodes]
        .sort((a, b) => b.pageRank - a.pageRank)
        .slice(0, 15);
    const startUrl = crawl.options.startUrl;
    const healthScore = auditSummary.healthScore ?? 100;
    const healthColor = healthScore >= 80 ? '#10b981' : healthScore >= 50 ? '#f59e0b' : '#ef4444';
    const generatedAt = new Date().toLocaleString();
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Call-a-Crawl by Webline Cloud Report — ${escapeHtml(startUrl)}</title>
  <style>
    @page { size: A4; margin: 16mm 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #1e293b;
      background: #ffffff;
      line-height: 1.5;
      margin: 0;
      padding: 24px;
      font-size: 13px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .brand { font-size: 20px; font-weight: 700; color: #0f172a; letter-spacing: -0.5px; }
    .badge {
      display: inline-block;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      border-radius: 4px;
      text-transform: uppercase;
    }
    .badge-primary { background: #e0e7ff; color: #3730a3; }
    .badge-high { background: #fee2e2; color: #991b1b; }
    .badge-med { background: #fef3c7; color: #92400e; }
    .badge-low { background: #f1f5f9; color: #475569; }

    .score-card {
      display: flex;
      align-items: center;
      gap: 16px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 16px 20px;
      margin-bottom: 24px;
    }
    .score-circle {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      border: 4px solid ${healthColor};
      color: ${healthColor};
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 22px;
      font-weight: 800;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 24px;
    }
    .kpi-item {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 12px;
    }
    .kpi-label { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600; }
    .kpi-value { font-size: 20px; font-weight: 700; color: #0f172a; margin-top: 4px; }

    h2 {
      font-size: 15px;
      font-weight: 700;
      color: #0f172a;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 6px;
      margin-top: 28px;
      margin-bottom: 12px;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin-bottom: 20px;
    }
    th {
      text-align: left;
      background: #f1f5f9;
      color: #475569;
      font-weight: 600;
      padding: 8px 10px;
      border-bottom: 1px solid #cbd5e1;
    }
    td {
      padding: 8px 10px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      word-break: break-word;
    }
    tr:nth-child(even) td { background: #f8fafc; }
    .page-break { page-break-after: always; }
    .nowrap { white-space: nowrap; }
    .print-btn {
      position: fixed;
      top: 16px;
      right: 16px;
      background: #2563eb;
      color: white;
      border: none;
      padding: 8px 16px;
      border-radius: 6px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(0,0,0,0.15);
    }
    @media print {
      .print-btn { display: none; }
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>

  <div class="header">
    <div>
      <div class="brand">Call-a-Crawl by Webline Cloud — Site Audit &amp; Topology Report</div>
      <div style="color:#64748b; font-size:12px; margin-top:3px;">
        Target: <b>${escapeHtml(startUrl)}</b> &bull; Generated: ${generatedAt}
      </div>
    </div>
    <div style="text-align:right">
      <span class="badge badge-primary">Crawl ID: ${escapeHtml(crawlId.slice(0, 8))}</span>
      <div style="color:#64748b; font-size:11px; margin-top:4px;">Engine v0.7.0</div>
    </div>
  </div>

  <div class="score-card">
    <div class="score-circle">${healthScore}</div>
    <div>
      <div style="font-size:16px; font-weight:700; color:#0f172a;">Site Technical Health Score</div>
      <div style="color:#64748b; font-size:12px; margin-top:2px;">
        Evaluated across ${counters.evaluated} crawled pages, identifying ${findings.length} technical SEO and linking findings.
      </div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-item">
      <div class="kpi-label">Pages Evaluated</div>
      <div class="kpi-value">${counters.evaluated}</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-label">Clean Success (2xx)</div>
      <div class="kpi-value" style="color:#10b981;">${counters.success}</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-label">Client/Server Errors</div>
      <div class="kpi-value" style="color:#ef4444;">${counters.error}</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-label">Orphan Pages</div>
      <div class="kpi-value" style="color:#f59e0b;">${orphans.orphans.length}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-item">
      <div class="kpi-label">Internal Edges</div>
      <div class="kpi-value">${graph.edges.length}</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-label">Broken Targets</div>
      <div class="kpi-value">${brokenClusters.distinctBrokenTargets}</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-label">Graph Density</div>
      <div class="kpi-value">${(graph.stats.density * 100).toFixed(2)}%</div>
    </div>
    <div class="kpi-item">
      <div class="kpi-label">High Severity Issues</div>
      <div class="kpi-value" style="color:#ef4444;">${auditSummary.bySeverity.high}</div>
    </div>
  </div>

  <h2>Technical SEO Audit Findings (${findings.length})</h2>
  ${findings.length === 0
        ? '<p style="color:#10b981; font-weight:500;">✓ Excellent! Zero technical SEO compliance findings detected.</p>'
        : `<table>
      <thead>
        <tr>
          <th style="width:100px;">Severity</th>
          <th style="width:110px;">Category</th>
          <th>Affected URL / Details</th>
          <th>Recommendation</th>
        </tr>
      </thead>
      <tbody>
        ${findings
            .slice(0, 35)
            .map((f) => {
            const sevClass = f.severity === 'high' ? 'badge-high' : f.severity === 'medium' ? 'badge-med' : 'badge-low';
            return `<tr>
            <td class="nowrap"><span class="badge ${sevClass}">${f.severity}</span></td>
            <td class="nowrap" style="font-weight:600; text-transform:capitalize;">${escapeHtml(f.category)}</td>
            <td>
              <div style="font-weight:600; color:#0f172a;">${escapeHtml(f.targetUrl)}</div>
              <div style="color:#64748b; font-size:11px;">Issue ID: <code>${escapeHtml(f.issueId)}</code></div>
            </td>
            <td>${escapeHtml(f.recommendation)}</td>
          </tr>`;
        })
            .join('')}
      </tbody>
    </table>
    ${findings.length > 35 ? `<p style="font-size:11px; color:#64748b;">Showing top 35 of ${findings.length} findings. Export CSV or Excel for complete list.</p>` : ''}`}

  <h2>Top Pages by Link Equity (PageRank)</h2>
  <table>
    <thead>
      <tr>
        <th style="width:50px;">Rank</th>
        <th>URL</th>
        <th style="width:70px;">Status</th>
        <th style="width:70px;">Inlinks</th>
        <th style="width:70px;">Outlinks</th>
        <th style="width:90px;">PageRank</th>
      </tr>
    </thead>
    <tbody>
      ${topPages
        .map((p, i) => `<tr>
        <td style="font-weight:700;">#${i + 1}</td>
        <td style="font-weight:500;">${escapeHtml(p.id)}</td>
        <td>${p.statusCode ?? '-'}</td>
        <td>${p.inDegree}</td>
        <td>${p.outDegree}</td>
        <td style="font-family:monospace; font-weight:600;">${(p.pageRank * 100).toFixed(3)}%</td>
      </tr>`)
        .join('')}
    </tbody>
  </table>

  ${brokenClusters.clusters.length > 0
        ? `<h2>Broken Links Summary (${brokenClusters.distinctBrokenTargets} Targets)</h2>
    <table>
      <thead>
        <tr>
          <th>Broken Target URL</th>
          <th style="width:80px;">Status</th>
          <th style="width:90px;">Backlinks</th>
          <th>Referring Sources</th>
        </tr>
      </thead>
      <tbody>
        ${brokenClusters.clusters
            .slice(0, 10)
            .map((c) => `<tr>
          <td style="font-weight:600; color:#ef4444;">${escapeHtml(c.targetUrl)}</td>
          <td><span class="badge badge-high">${c.targetStatus ?? 'Err'}</span></td>
          <td style="font-weight:700;">${c.inboundCount}</td>
          <td style="font-size:11px; color:#475569;">${c.sources.slice(0, 3).map((s) => escapeHtml(s.sourceUrl)).join('<br>')}</td>
        </tr>`)
            .join('')}
      </tbody>
    </table>`
        : ''}

  <div style="margin-top:32px; border-top:1px solid #e2e8f0; padding-top:12px; font-size:11px; color:#94a3b8; text-align:center;">
    Call-a-Crawl by Webline Cloud &bull; Created by <a href="https://whoisnavneet.com/">Navneet Kumar (whoisnavneet.com)</a>
  </div>
</body>
</html>`;
}
/**
 * Generates an executive PDF report binary using Playwright Chromium.
 */
export async function generatePdfReport(store, crawlId) {
    const html = generateHtmlReport(store, crawlId);
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage();
        await page.setContent(html, { waitUntil: 'domcontentloaded' });
        const pdf = await page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' },
        });
        return Buffer.from(pdf);
    }
    finally {
        await browser.close().catch(() => undefined);
    }
}
