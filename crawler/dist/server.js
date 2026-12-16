import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import Fastify from 'fastify';
import { testDbConnection, generateExternalSqlDump, syncToExternalDb, DEFAULT_DB_CONFIG, } from './core/db-connector.js';
import { exportCrawl, importBundle, parseUrlList } from './core/exporters.js';
import { launchInteractiveLogin, parseCookies, testSessionAuth } from './core/profile.js';
import { generateHtmlReport, generatePdfReport } from './core/report.js';
import { scrapeUrl, mapWebsite } from './core/scraper.js';
import { LIMITS } from './core/types.js';
import { calculateNextRun, dispatchWebhook, CrawlSchedulerRunner, trackScheduleRun } from './core/scheduler.js';
const INDEX_PATH = new URL('../public/index.html', import.meta.url);
const FORMATS = [
    'json',
    'csv',
    'jsonl',
    'wcrawl',
    'markdown',
    'xlsx',
    'full-xlsx',
    'assets-csv',
    'assets-xlsx',
    'audit-csv',
    'audit-xlsx',
    'graphml',
    'gexf',
    'cytoscape',
    'pdf',
];
export function buildServer(manager, port = 3001, options = {}) {
    const app = Fastify({ logger: false, bodyLimit: 200 * 1024 * 1024 });
    // Dynamic host allow-list & configuration
    let dynamicAllowAll = options.allowAllHosts || process.env.ALLOW_ALL_HOSTS === '1' || process.env.ALLOW_ALL_HOSTS === 'true';
    let allowedHostsMode = manager.store.getSetting('allowedHostsMode', dynamicAllowAll ? 'all' : 'localhost');
    let customAllowedHosts = manager.store.getSetting('customAllowedHosts', '');
    const savedBudget = parseInt(manager.store.getSetting('memoryBudgetMb', ''), 10);
    if (savedBudget >= 512 && savedBudget <= 16384) {
        LIMITS.memoryBudgetMb = savedBudget;
    }
    // Guard against DNS-rebinding while flexibly supporting localhost, LAN (0.0.0.0), and custom domains
    const isAllowedHost = (rawHost) => {
        if (dynamicAllowAll || allowedHostsMode === 'all') {
            return true;
        }
        const host = rawHost.toLowerCase().trim().replace(/:\d+$/, ''); // strip port
        if (host === '127.0.0.1' || host === 'localhost')
            return true;
        // Local area network IP addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
        if (allowedHostsMode === 'lan' || allowedHostsMode === '0.0.0.0') {
            if (/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(host))
                return true;
        }
        // Cloudflare Tunnels (*.trycloudflare.com, *.cfargotunnel.com) & ngrok when mode permits
        if (allowedHostsMode === 'tunnels' || allowedHostsMode === 'all') {
            if (host.endsWith('.trycloudflare.com') || host.endsWith('.cfargotunnel.com'))
                return true;
            if (host.endsWith('.ngrok-free.app') || host.endsWith('.ngrok.io') || host.endsWith('.loca.lt') || host.endsWith('.pinggy.link')) {
                return true;
            }
        }
        // Custom allowed host overrides
        const envHosts = (process.env.ALLOWED_HOSTS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const dbHosts = customAllowedHosts.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const customList = [...envHosts, ...dbHosts, ...(options.allowedHosts ?? []).map(s => s.toLowerCase())];
        if (customList.includes(host))
            return true;
        return false;
    };
    app.addHook('onRequest', async (req, reply) => {
        const hostHeader = String(req.headers.host ?? '');
        const origin = req.headers.origin;
        if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
            try { if (new URL(origin).host !== hostHeader) throw new Error(); }
            catch { return reply.code(403).send({ error: 'Cross-origin request denied' }); }
        }
        if (req.headers['sec-fetch-site'] === 'cross-site' && req.url.startsWith('/api/')) return reply.code(403).send({ error: 'Cross-site API request denied' });
        if (!isAllowedHost(hostHeader)) {
            return reply.code(403).send({
                error: `Forbidden host: "${hostHeader}". Host restriction is set to "${allowedHostsMode}". Update host permissions in Admin Console or set ALLOW_ALL_HOSTS=1.`,
            });
        }
    });
    app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => {
        done(null, body);
    });
    app.addContentTypeParser('text/plain', { parseAs: 'string' }, (_req, body, done) => {
        done(null, body);
    });
    app.get('/', async (_req, reply) => reply.type('text/html; charset=utf-8').send(readFileSync(INDEX_PATH)));
    app.get('/api/health', async () => ({ ok: true, version: '0.9.1' }));
    // --- Call-a-Crawl Instant Scrape & Domain Map Endpoints ---
    app.post('/api/scrape', async (req, reply) => {
        const body = (req.body ?? {});
        if (!body.url)
            return reply.code(400).send({ success: false, error: 'url is required' });
        if (body.profileId) {
            const p = manager.store.getProfile(body.profileId);
            if (p) {
                body.cookies = p.cookies;
                body.headers = p.headers;
                body.storageState = p.storageState;
            }
        }
        try {
            const res = await scrapeUrl(body);
            if (!res.success)
                return reply.code(422).send(res);
            return res;
        }
        catch (e) {
            return reply.code(500).send({ success: false, error: e.message });
        }
    });
    app.post('/api/map', async (req, reply) => {
        const body = (req.body ?? {});
        if (!body.url)
            return reply.code(400).send({ success: false, error: 'url is required', links: [] });
        try {
            const res = await mapWebsite(body);
            if (!res.success)
                return reply.code(422).send(res);
            return res;
        }
        catch (e) {
            return reply.code(500).send({ success: false, error: e.message, links: [] });
        }
    });
    app.get('/api/crawls', async () => ({
        crawls: manager.store.listCrawls().map((c) => {
            const counters = manager.store.counters(c.id);
            let auditSummary = { healthScore: 100, totalFindings: 0 };
            try {
                const s = manager.store.getAuditSummary(c.id);
                auditSummary = { healthScore: s.healthScore, totalFindings: s.totalFindings };
            }
            catch { }
            let assetCounters = { totalImages: 0, missingAlt: 0, totalScripts: 0, totalStylesheets: 0, totalDocuments: 0, totalForms: 0 };
            try {
                assetCounters = manager.store.assetCounters(c.id);
            }
            catch { }
            return {
                id: c.id,
                name: c.name || c.options.name || null,
                startUrl: c.options.startUrl,
                state: c.state,
                createdAt: c.createdAt,
                startedAt: c.startedAt,
                finishedAt: c.finishedAt,
                options: c.options,
                counters,
                auditSummary,
                assetCounters,
                isRunning: manager.isRunning(c.id),
            };
        }),
    }));
    app.post('/api/crawls', async (req, reply) => {
        const body = (req.body ?? {});
        const seeds = Array.isArray(body.seedUrls) ? body.seedUrls : parseUrlList(String(body.seedUrls ?? ''));
        try {
            // Only validated fields are forwarded; allowPrivateNetwork can never come from a request.
            const id = await manager.start({
                startUrl: body.startUrl,
                maxPages: body.maxPages,
                maxDepth: body.maxDepth,
                concurrency: body.concurrency,
                delayMs: body.delayMs,
                respectRobots: body.respectRobots,
                userAgent: body.userAgent,
                subdomainMode: body.subdomainMode,
                maxRetries: body.maxRetries,
                minJitterMs: body.minJitterMs,
                maxJitterMs: body.maxJitterMs,
                name: body.name,
                enableExtractionQuality: body.enableExtractionQuality,
                profileId: body.profileId,
                customRules: Array.isArray(body.customRules) ? body.customRules : undefined,
                webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : undefined,
            }, seeds);
            return reply.code(201).send({ id });
        }
        catch (e) {
            return reply.code(400).send({ error: e.message });
        }
    });
    // --- Stage 8: Authenticated Sessions & Human-Session Handoff ---
    app.get('/api/profiles', async () => {
        return { profiles: manager.store.listProfiles() };
    });
    app.get('/api/profiles/:id', async (req, reply) => {
        const { id } = req.params;
        const profile = manager.store.getProfile(id);
        if (!profile)
            return reply.code(404).send({ error: 'Profile not found' });
        return { profile };
    });
    app.post('/api/profiles', async (req, reply) => {
        const body = (req.body ?? {});
        let domain = (body.domain ?? '').trim().toLowerCase().replace(/^https?:\/\//i, '').split('/')[0];
        let cookies = [];
        if (body.rawCookies && typeof body.rawCookies === 'string') {
            try {
                cookies = parseCookies(body.rawCookies, domain, body.password);
            }
            catch (err) {
                return reply.code(400).send({ ok: false, error: err.message });
            }
        }
        else if (Array.isArray(body.cookies)) {
            cookies = body.cookies;
        }
        if (cookies.length === 0 && body.rawCookies) {
            return reply.code(400).send({ ok: false, error: 'No valid cookies found in provided input.' });
        }
        if (!domain && cookies.length > 0 && cookies[0]?.domain) {
            domain = cookies[0].domain.replace(/^\./, '');
        }
        if (!domain)
            domain = 'custom-session';
        const id = randomUUID();
        const now = new Date().toISOString();
        const profile = {
            id,
            name: (body.name ?? '').trim() || `Session - ${domain}`,
            domain,
            cookies,
            headers: body.headers && typeof body.headers === 'object' ? body.headers : {},
            storageState: body.storageState,
            userAgent: body.userAgent,
            createdAt: now,
            updatedAt: now,
        };
        manager.store.saveProfile(profile);
        return reply.code(201).send({ ok: true, profile });
    });
    app.delete('/api/profiles/:id', async (req, reply) => {
        const { id } = req.params;
        const p = manager.store.getProfile(id);
        if (!p)
            return reply.code(404).send({ error: 'Profile not found' });
        manager.store.deleteProfile(id);
        return { ok: true, deleted: id };
    });
    app.post('/api/profiles/interactive-login', async (req, reply) => {
        const body = (req.body ?? {});
        let rawUrl = (body.url ?? '').trim();
        if (!rawUrl)
            return reply.code(400).send({ error: 'url is required' });
        if (!/^https?:\/\//i.test(rawUrl)) {
            rawUrl = 'https://' + rawUrl;
        }
        let targetDomain = '';
        try {
            targetDomain = new URL(rawUrl).hostname;
        }
        catch {
            return reply.code(400).send({ error: 'Invalid URL provided' });
        }
        try {
            console.log(`[interactive-login] Launching visible browser for ${rawUrl}...`);
            const result = await launchInteractiveLogin(rawUrl, body.timeoutMs ?? 180_000);
            const id = randomUUID();
            const now = new Date().toISOString();
            const profile = {
                id,
                name: (body.name ?? '').trim() || `Interactive Login - ${targetDomain}`,
                domain: targetDomain,
                cookies: result.cookies,
                headers: {},
                storageState: result.storageState,
                createdAt: now,
                updatedAt: now,
            };
            manager.store.saveProfile(profile);
            return reply.code(201).send({
                ok: true,
                profile,
                cookieCount: result.cookies.length,
                hasStorageState: Boolean(result.storageState),
            });
        }
        catch (e) {
            return reply.code(500).send({ error: e.message });
        }
    });
    app.post('/api/profiles/test', async (req, reply) => {
        const body = (req.body ?? {});
        if (!body.testUrl) {
            return reply.code(400).send({ ok: false, error: 'testUrl is required' });
        }
        let profile = null;
        if (body.profileId) {
            profile = manager.store.getProfile(body.profileId);
        }
        if (!profile) {
            let targetDomain = body.domain || '';
            try {
                if (!targetDomain)
                    targetDomain = new URL(body.testUrl).hostname;
            }
            catch {
                targetDomain = 'target.domain';
            }
            let cookies = [];
            if (body.rawCookies) {
                try {
                    cookies = parseCookies(body.rawCookies, targetDomain, body.password);
                }
                catch (err) {
                    return reply.code(400).send({ ok: false, error: `Cookie parsing error: ${err.message}` });
                }
            }
            profile = {
                id: 'transient-test',
                name: 'Transient Test Session',
                domain: targetDomain,
                cookies,
                headers: body.headers || {},
                userAgent: body.userAgent,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
        }
        const result = await testSessionAuth(profile, body.testUrl);
        return result;
    });
    app.get('/api/crawls/:id/redirects', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        return { redirects: manager.store.listRedirectChains(id) };
    });
    app.get('/api/crawls/:id/duplicates', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        return { duplicates: manager.store.findDuplicates(id) };
    });
    const handlePageDetail = async (req, reply) => {
        const { id } = req.params;
        const { url } = req.query;
        if (!url)
            return reply.code(400).send({ error: 'url query parameter is required' });
        const detail = manager.pageDetail(id, url);
        if (!detail)
            return reply.code(404).send({ error: 'Page not found in this crawl' });
        return detail;
    };
    app.get('/api/crawls/:id/page-detail', handlePageDetail);
    app.get('/api/crawls/:id/page', handlePageDetail);
    app.get('/api/crawls/:id', async (req, reply) => {
        const { id } = req.params;
        const q = req.query;
        const crawl = manager.store.getCrawl(id);
        if (!crawl)
            return reply.code(404).send({ error: 'Crawl not found' });
        const queryResult = manager.queryPages(id, {
            search: q.search,
            statusCategory: q.statusCategory,
            statusCode: q.statusCode ? Number(q.statusCode) : undefined,
            outcome: q.outcome,
            fetchMethod: q.method,
            depth: q.depth !== undefined && q.depth !== 'all' ? Number(q.depth) : undefined,
            sortBy: q.sortBy,
            sortOrder: q.sortOrder,
            offset: Math.max(Number(q.offset) || 0, 0),
            limit: Math.min(Math.max(Number(q.limit) || 500, 1), 5000),
        });
        return {
            crawl,
            counters: manager.store.counters(id),
            assetCounters: manager.assetCounters(id),
            pages: queryResult.pages,
            total: queryResult.total,
            filtered: queryResult.filtered,
            logs: manager.store.logs(id, 200),
        };
    });
    app.get('/api/crawls/:id/assets', async (req, reply) => {
        const { id } = req.params;
        const q = req.query;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        const isInternal = q.isInternal !== undefined ? q.isInternal === 'true' : undefined;
        const missingAltOnly = q.missingAltOnly === 'true';
        const res = manager.queryAssets(id, {
            type: q.type,
            isInternal,
            missingAltOnly,
            search: q.search,
            offset: Math.max(Number(q.offset) || 0, 0),
            limit: Math.min(Math.max(Number(q.limit) || 500, 1), 5000),
        });
        return {
            ...res,
            counters: manager.assetCounters(id),
        };
    });
    app.get('/api/crawls/:id/forms', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        return { forms: manager.queryForms(id) };
    });
    // --- Technical Audit Endpoints ---
    app.get('/api/crawls/:id/audit', async (req, reply) => {
        const { id } = req.params;
        const q = req.query;
        const crawl = manager.store.getCrawl(id);
        if (!crawl)
            return reply.code(404).send({ error: 'Crawl not found' });
        const isRunning = manager.isRunning(id);
        const counters = manager.store.counters(id);
        let findings = manager.getAuditFindings(id, {
            category: q.category,
            severity: q.severity,
            search: q.search,
        });
        let summary = manager.getAuditSummary(id);
        // If findings are empty, but the crawl has evaluated pages and is not actively running, auto-generate!
        if (findings.length === 0 && !isRunning && counters.evaluated > 0) {
            try {
                findings = manager.runAudit(id);
                summary = manager.getAuditSummary(id);
            }
            catch (err) {
                // Fallback to empty if error
            }
        }
        return {
            crawlId: id,
            summary,
            findings,
            isRunning,
            counters,
        };
    });
    app.post('/api/crawls/:id/audit', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        const findings = manager.runAudit(id);
        const summary = manager.getAuditSummary(id);
        return {
            crawlId: id,
            summary,
            findings,
            isRunning: manager.isRunning(id),
        };
    });
    app.get('/api/crawls/:id/audit/compare', async (req, reply) => {
        const { id } = req.params;
        const q = req.query;
        if (!q.targetId)
            return reply.code(400).send({ error: 'targetId query parameter is required' });
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: `Base crawl ${id} not found` });
        if (!manager.store.getCrawl(q.targetId))
            return reply.code(404).send({ error: `Target crawl ${q.targetId} not found` });
        return manager.compareAudits(id, q.targetId);
    });
    // --- Stage 7: Reusable Graph Engine Endpoints ---
    app.get('/api/crawls/:id/graph', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        const graph = manager.getInternalLinkGraph(id);
        const hierarchyTree = manager.getCrawlHierarchyTree(id);
        const orphans = manager.getOrphanReport(id);
        const brokenClusters = manager.getBrokenLinkClusters(id);
        return {
            ...graph,
            hierarchyTree: hierarchyTree.tree,
            orphans,
            brokenClusters,
            isRunning: manager.isRunning(id),
            counters: manager.store.counters(id),
        };
    });
    app.get('/api/crawls/:id/graph/tree', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        return manager.getCrawlHierarchyTree(id);
    });
    app.get('/api/crawls/:id/graph/orphans', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        return manager.getOrphanReport(id);
    });
    app.get('/api/crawls/:id/graph/broken-clusters', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        return manager.getBrokenLinkClusters(id);
    });
    app.get('/api/crawls/:id/graph/compare', async (req, reply) => {
        const { id } = req.params;
        const q = req.query;
        if (!q.targetId)
            return reply.code(400).send({ error: 'targetId query parameter is required' });
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: `Base crawl ${id} not found` });
        if (!manager.store.getCrawl(q.targetId))
            return reply.code(404).send({ error: `Target crawl ${q.targetId} not found` });
        return manager.compareGraphs(id, q.targetId);
    });
    app.get('/api/crawls/:id/compare', async (req, reply) => {
        const { id } = req.params;
        const q = req.query;
        if (!q.targetId)
            return reply.code(400).send({ error: 'targetId query parameter is required' });
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: `Base crawl ${id} not found` });
        if (!manager.store.getCrawl(q.targetId))
            return reply.code(404).send({ error: `Target crawl ${q.targetId} not found` });
        const comparison = manager.compareCrawls(id, q.targetId);
        const graphDiff = manager.compareGraphs(id, q.targetId);
        return {
            ok: true,
            ...comparison,
            graphDiff,
        };
    });
    app.post('/api/crawls/:id/stop', async (req, reply) => {
        const { id } = req.params;
        return manager.stop(id) ? { ok: true } : reply.code(409).send({ error: 'Crawl is not running' });
    });
    app.post('/api/crawls/:id/resume', async (req, reply) => {
        const { id } = req.params;
        try {
            await manager.resume(id);
            return { ok: true };
        }
        catch (e) {
            return reply.code(409).send({ error: e.message });
        }
    });
    app.post('/api/crawls/:id/rename', async (req, reply) => {
        const { id } = req.params;
        const body = (req.body ?? {});
        const name = String(body.name ?? '').trim();
        if (!name)
            return reply.code(400).send({ error: 'name is required' });
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        manager.store.renameCrawl(id, name);
        return { ok: true, id, name };
    });
    app.post('/api/crawls/:id/node-label', async (req, reply) => {
        const { id } = req.params;
        const body = (req.body ?? {});
        const url = String(body.url ?? '').trim();
        const label = String(body.label ?? '').trim();
        if (!url)
            return reply.code(400).send({ error: 'url is required' });
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        manager.store.setPageCustomLabel(id, url, label);
        return { ok: true, id, url, label };
    });
    // --- Network Logs Endpoints ---
    app.get('/api/crawls/:id/network-logs', async (req, reply) => {
        const { id } = req.params;
        const q = req.query;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        return manager.store.queryNetworkLogs(id, {
            statusCategory: q.statusCategory,
            resourceType: q.resourceType,
            search: q.search,
            offset: Number(q.offset) || 0,
            limit: Number(q.limit) || 250,
        });
    });
    app.post('/api/crawls/:id/network-logs/clear', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        manager.store.clearNetworkLogs(id);
        return { ok: true, message: 'Network logs cleared.' };
    });
    app.get('/api/crawls/:id/network-logs/export', async (req, reply) => {
        const { id } = req.params;
        const format = String(req.query.format ?? 'har').toLowerCase();
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        if (format === 'har') {
            const har = manager.store.exportNetworkLogsHar(id);
            return reply
                .header('content-disposition', `attachment; filename="crawl-${id.slice(0, 8)}-network.har"`)
                .type('application/json')
                .send(JSON.stringify(har, null, 2));
        }
        else if (format === 'csv') {
            const csv = manager.store.exportNetworkLogsCsv(id);
            return reply
                .header('content-disposition', `attachment; filename="crawl-${id.slice(0, 8)}-network.csv"`)
                .type('text/csv')
                .send(csv);
        }
        else {
            const logs = manager.store.queryNetworkLogs(id, { limit: 5000 });
            return reply
                .header('content-disposition', `attachment; filename="crawl-${id.slice(0, 8)}-network.json"`)
                .type('application/json')
                .send(JSON.stringify(logs, null, 2));
        }
    });
    app.get('/api/crawls/:id/export', async (req, reply) => {
        const { id } = req.params;
        const format = String(req.query.format ?? 'json');
        if (!FORMATS.includes(format))
            return reply.code(400).send({ error: `format must be one of ${FORMATS.join(', ')}` });
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        if (format === 'pdf') {
            try {
                const pdfBuf = await generatePdfReport(manager.store, id);
                return reply
                    .header('content-disposition', `attachment; filename="crawl-${id.slice(0, 8)}-report.pdf"`)
                    .type('application/pdf')
                    .send(pdfBuf);
            }
            catch (e) {
                return reply.code(500).send({ error: `Failed to generate PDF: ${e.message}` });
            }
        }
        const out = exportCrawl(manager.store, id, format);
        return reply
            .header('content-disposition', `attachment; filename="crawl-${id.slice(0, 8)}.${out.extension}"`)
            .type(out.contentType)
            .send(out.body);
    });
    app.get('/api/crawls/:id/report', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        const html = generateHtmlReport(manager.store, id);
        return reply.type('text/html; charset=utf-8').send(html);
    });
    app.post('/api/import/bundle', async (req, reply) => {
        if (!Buffer.isBuffer(req.body))
            return reply.code(415).send({ error: 'Send the .wcrawl file as application/octet-stream' });
        try {
            return reply.code(201).send({ id: importBundle(manager.store, req.body) });
        }
        catch (e) {
            return reply.code(400).send({ error: e.message });
        }
    });
    // --- Admin Panel API ---
    app.get('/api/admin/system', async () => {
        const mem = process.memoryUsage();
        const stats = manager.store.getStorageStats();
        const crawls = manager.store.listCrawls(100).map((c) => ({
            id: c.id,
            startUrl: c.options.startUrl,
            state: c.state,
            createdAt: c.createdAt,
            startedAt: c.startedAt,
            finishedAt: c.finishedAt,
            options: c.options,
            counters: manager.store.counters(c.id),
            isRunning: manager.isRunning(c.id),
        }));
        return {
            version: '0.9.1',
            nodeName: manager.store.getSetting('nodeName', os.hostname()),
            uptimeSec: Math.floor(process.uptime()),
            system: {
                platform: process.platform,
                arch: process.arch,
                nodeVersion: process.version,
                nodeName: manager.store.getSetting('nodeName', os.hostname()),
            },
            memory: {
                heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
                heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
                rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
                budgetMb: LIMITS.memoryBudgetMb,
            },
            limits: {
                defaultMaxPages: 500,
                hardMaxPages: 10_000,
                defaultMaxDepth: 5,
                hardMaxDepth: 50,
                defaultConcurrency: 3,
                hardConcurrency: 8,
                memoryBudgetMb: LIMITS.memoryBudgetMb,
            },
            storage: stats,
            crawls,
        };
    });
    app.get('/api/admin/config', async () => {
        return {
            nodeName: manager.store.getSetting('nodeName', os.hostname()),
            allowedHostsMode,
            customAllowedHosts,
            memoryBudgetMb: LIMITS.memoryBudgetMb,
            cookieFallbackEnabled: manager.store.getSetting('cookieFallbackEnabled', 'true') === 'true',
            cookieFallbackProfileId: manager.store.getSetting('cookieFallbackProfileId', ''),
            listenHost: options.listenHost || '127.0.0.1',
            listenPort: port,
        };
    });
    app.post('/api/admin/config', async (req) => {
        const body = req.body || {};
        if (typeof body.nodeName === 'string') {
            const nodeName = body.nodeName.trim() || os.hostname();
            manager.store.setSetting('nodeName', nodeName);
        }
        if (typeof body.allowedHostsMode === 'string') {
            allowedHostsMode = body.allowedHostsMode;
            manager.store.setSetting('allowedHostsMode', allowedHostsMode);
            if (allowedHostsMode === 'all')
                dynamicAllowAll = true;
            else if (allowedHostsMode === 'localhost')
                dynamicAllowAll = false;
        }
        if (typeof body.customAllowedHosts === 'string') {
            customAllowedHosts = body.customAllowedHosts;
            manager.store.setSetting('customAllowedHosts', customAllowedHosts);
        }
        if (typeof body.memoryBudgetMb === 'number' && body.memoryBudgetMb >= 512 && body.memoryBudgetMb <= 16384) {
            LIMITS.memoryBudgetMb = body.memoryBudgetMb;
            manager.store.setSetting('memoryBudgetMb', String(body.memoryBudgetMb));
        }
        if (typeof body.cookieFallbackEnabled === 'boolean') {
            manager.store.setSetting('cookieFallbackEnabled', String(body.cookieFallbackEnabled));
        }
        if (typeof body.cookieFallbackProfileId === 'string') {
            manager.store.setSetting('cookieFallbackProfileId', body.cookieFallbackProfileId);
        }
        return {
            ok: true,
            config: {
                nodeName: manager.store.getSetting('nodeName', os.hostname()),
                allowedHostsMode,
                customAllowedHosts,
                memoryBudgetMb: LIMITS.memoryBudgetMb,
                cookieFallbackEnabled: manager.store.getSetting('cookieFallbackEnabled', 'true') === 'true',
                cookieFallbackProfileId: manager.store.getSetting('cookieFallbackProfileId', ''),
                listenHost: options.listenHost || '127.0.0.1',
                listenPort: port,
            },
        };
    });
    app.delete('/api/admin/crawls/:id', async (req, reply) => {
        const { id } = req.params;
        if (!manager.store.getCrawl(id))
            return reply.code(404).send({ error: 'Crawl not found' });
        manager.delete(id);
        return { ok: true, deleted: id };
    });
    app.post('/api/admin/clear-history', async () => {
        const deletedCount = manager.store.clearFinishedCrawls();
        return { ok: true, deletedCount };
    });
    app.post('/api/admin/vacuum', async () => {
        manager.store.vacuum();
        return { ok: true, storage: manager.store.getStorageStats() };
    });
    app.get('/api/admin/database/export', async (_req, reply) => {
        try {
            const buf = manager.exportDatabase();
            const dateStr = new Date().toISOString().slice(0, 10);
            return reply
                .header('content-disposition', `attachment; filename="call-a-crawl-backup-${dateStr}.db"`)
                .type('application/vnd.sqlite3')
                .send(buf);
        }
        catch (e) {
            return reply.code(500).send({ error: e.message });
        }
    });
    app.post('/api/admin/database/import', async (req, reply) => {
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
            return reply.code(400).send({ error: 'Send the SQLite .db file as application/octet-stream' });
        }
        try {
            manager.importDatabase(req.body);
            return { ok: true, message: 'Database successfully imported and restored.' };
        }
        catch (e) {
            return reply.code(400).send({ error: e.message });
        }
    });
    // --- External Database Connector Endpoints ---
    app.get('/api/admin/db/config', async () => {
        const raw = manager.store.getSetting('externalDbConfig', '');
        let config = { ...DEFAULT_DB_CONFIG };
        if (raw) {
            try {
                config = { ...config, ...JSON.parse(raw) };
            }
            catch { }
        }
        const lastSyncAt = manager.store.getSetting('externalDbLastSyncAt', '');
        const lastStatus = manager.store.getSetting('externalDbStatus', config.status || 'disconnected');
        const safePassword = config.password ? '••••••••' : '';
        return {
            config: {
                ...config,
                password: safePassword,
                hasPassword: Boolean(config.password),
                lastSyncAt: lastSyncAt || config.lastSyncAt,
                status: lastStatus,
            },
        };
    });
    app.post('/api/admin/db/config', async (req) => {
        const body = (req.body ?? {});
        const raw = manager.store.getSetting('externalDbConfig', '');
        let existing = { ...DEFAULT_DB_CONFIG };
        if (raw) {
            try {
                existing = { ...existing, ...JSON.parse(raw) };
            }
            catch { }
        }
        const updated = {
            ...existing,
            enabled: typeof body.enabled === 'boolean' ? body.enabled : existing.enabled,
            engine: body.engine === 'mysql' ? 'mysql' : body.engine === 'sqlite_remote' ? 'sqlite_remote' : 'postgres',
            host: typeof body.host === 'string' ? body.host.trim() : existing.host,
            port: Number(body.port) || existing.port,
            database: typeof body.database === 'string' ? body.database.trim() : existing.database,
            username: typeof body.username === 'string' ? body.username.trim() : existing.username,
            password: typeof body.password === 'string' && body.password !== '••••••••' ? body.password : existing.password,
            ssl: typeof body.ssl === 'boolean' ? body.ssl : existing.ssl,
            connectionUri: typeof body.connectionUri === 'string' ? body.connectionUri.trim() : existing.connectionUri,
            tablePrefix: typeof body.tablePrefix === 'string' ? body.tablePrefix.trim() : existing.tablePrefix,
            autoSyncOnComplete: typeof body.autoSyncOnComplete === 'boolean' ? body.autoSyncOnComplete : existing.autoSyncOnComplete,
        };
        manager.store.setSetting('externalDbConfig', JSON.stringify(updated));
        return {
            ok: true,
            config: {
                ...updated,
                password: updated.password ? '••••••••' : '',
                hasPassword: Boolean(updated.password),
            },
        };
    });
    app.post('/api/admin/db/test', async (req) => {
        const body = (req.body ?? {});
        const raw = manager.store.getSetting('externalDbConfig', '');
        let currentConfig = { ...DEFAULT_DB_CONFIG };
        if (raw) {
            try {
                currentConfig = { ...currentConfig, ...JSON.parse(raw) };
            }
            catch { }
        }
        const merged = {
            ...currentConfig,
            ...body,
            password: body.password && body.password !== '••••••••' ? body.password : currentConfig.password,
        };
        const res = await testDbConnection(merged);
        const now = new Date().toISOString();
        manager.store.setSetting('externalDbStatus', res.ok ? 'connected' : 'error');
        manager.store.setSetting('externalDbLastTestedAt', now);
        return { ...res, testedAt: now };
    });
    app.post('/api/admin/db/sync', async (req, reply) => {
        const body = (req.body ?? {});
        const raw = manager.store.getSetting('externalDbConfig', '');
        let config = { ...DEFAULT_DB_CONFIG };
        if (raw) {
            try {
                config = { ...config, ...JSON.parse(raw) };
            }
            catch { }
        }
        if (body.config) {
            config = { ...config, ...body.config };
        }
        try {
            const res = await syncToExternalDb(manager.store, config, body.crawlId);
            return res;
        }
        catch (e) {
            return reply.code(400).send({ ok: false, error: e.message });
        }
    });
    app.get('/api/admin/db/export-sql', async (req, reply) => {
        const q = req.query;
        const engine = q.engine === 'mysql' ? 'mysql' : 'postgres';
        const prefix = q.prefix || 'cac_';
        const dump = generateExternalSqlDump(manager.store, q.crawlId, engine, prefix);
        const filename = `call-a-crawl-${engine}-export-${new Date().toISOString().slice(0, 10)}.sql`;
        return reply
            .header('content-disposition', `attachment; filename="${filename}"`)
            .type('application/sql')
            .send(dump.sql);
    });
    // --- SQLite Database Manager & Snapshot Endpoints ---
    app.get('/api/admin/db/tables', async () => {
        return { tables: manager.store.getTableOverview() };
    });
    app.get('/api/admin/db/table/:name', async (req, reply) => {
        const { name } = req.params;
        const q = req.query;
        const offset = Math.max(0, parseInt(q.offset || '0', 10) || 0);
        const limit = Math.min(200, Math.max(1, parseInt(q.limit || '50', 10) || 50));
        const search = q.search || '';
        try {
            const data = manager.store.browseTable(name, offset, limit, search);
            return { table: name, offset, limit, search, ...data };
        }
        catch (err) {
            return reply.code(400).send({ error: err.message });
        }
    });
    app.post('/api/admin/db/query', async (req, reply) => {
        const body = (req.body ?? {});
        if (!body.sql) {
            return reply.code(400).send({ error: 'sql query string is required' });
        }
        try {
            const result = manager.store.executeReadOnlyQuery(body.sql);
            return result;
        }
        catch (err) {
            return reply.code(400).send({ error: err.message });
        }
    });
    app.get('/api/admin/db/snapshots', async () => {
        return { snapshots: manager.store.listSnapshots() };
    });
    app.post('/api/admin/db/snapshots', async (req, reply) => {
        try {
            const snapshot = manager.store.createSnapshot();
            return { ok: true, snapshot };
        }
        catch (err) {
            return reply.code(500).send({ ok: false, error: err.message });
        }
    });
    app.post('/api/admin/db/snapshots/restore', async (req, reply) => {
        const body = (req.body ?? {});
        if (!body.filename) {
            return reply.code(400).send({ error: 'filename is required' });
        }
        if (manager.hasRunning()) {
            return reply.code(409).send({ error: 'Cannot restore database snapshot while crawls are actively running. Stop all crawls first.' });
        }
        try {
            manager.store.restoreSnapshot(body.filename);
            return { ok: true, message: `Successfully restored snapshot ${body.filename}` };
        }
        catch (err) {
            return reply.code(400).send({ ok: false, error: err.message });
        }
    });
    // --- Stage 11: Schedules & Webhook Endpoints ---
    const scheduler = new CrawlSchedulerRunner(manager);
    scheduler.start();
    app.addHook('onClose', () => scheduler.stop());
    app.get('/api/schedules', async () => {
        return { schedules: manager.store.listSchedules() };
    });
    app.post('/api/schedules', async (req, reply) => {
        const body = (req.body ?? {});
        if (!body.name || !body.startUrl) {
            return reply.code(400).send({ error: 'name and startUrl are required' });
        }
        const id = body.id || randomUUID();
        const now = new Date();
        const cronExpr = body.cronExpression || 'daily';
        let nextRunAt;
        try { nextRunAt = calculateNextRun(cronExpr, now); } catch (e) { return reply.code(400).send({error: e.message}); }
        const schedule = {
            id,
            name: body.name.trim(),
            startUrl: body.startUrl.trim(),
            cronExpression: cronExpr,
            options: body.options || {
                startUrl: body.startUrl.trim(),
                maxPages: 500,
                maxDepth: 5,
                concurrency: 3,
                delayMs: 100,
                respectRobots: true,
                userAgent: 'Call-a-Crawl/0.9.1',
                subdomainMode: 'apex_www',
                maxRetries: 2,
                allowPrivateNetwork: false,
            },
            enabled: body.enabled !== false,
            lastRunAt: body.lastRunAt,
            nextRunAt,
            lastCrawlId: body.lastCrawlId,
            lastStatus: body.lastStatus,
            createdAt: body.createdAt || now.toISOString(),
            updatedAt: now.toISOString(),
        };
        manager.store.saveSchedule(schedule);
        return { ok: true, schedule };
    });
    app.delete('/api/schedules/:id', async (req) => {
        const { id } = req.params;
        manager.store.deleteSchedule(id);
        return { ok: true };
    });
    app.post('/api/schedules/:id/run', async (req, reply) => {
        const { id } = req.params;
        const s = manager.store.getSchedule(id);
        if (!s)
            return reply.code(404).send({ error: 'Schedule not found' });
        if (s.lastCrawlId && manager.isRunning(s.lastCrawlId)) return reply.code(409).send({error: 'Schedule already running'});
        const crawlId = await manager.start({
            ...s.options,
            startUrl: s.startUrl,
            name: `${s.name} [⚡ Manual Trigger]`,
        });
        manager.store.updateScheduleRun(id, new Date().toISOString(), s.nextRunAt || calculateNextRun(s.cronExpression), crawlId, 'running');
        trackScheduleRun(manager, id, crawlId);
        return { ok: true, crawlId };
    });
    app.get('/api/admin/webhooks', async () => {
        const raw = manager.store.getSetting('webhookConfig', '');
        let config = { url: '', enabled: false, events: ['crawl_completed', 'crawl_failed'] };
        if (raw) {
            try {
                config = { ...config, ...JSON.parse(raw) };
            }
            catch { }
        }
        return { config };
    });
    app.post('/api/admin/webhooks', async (req) => {
        const body = (req.body ?? {});
        const raw = manager.store.getSetting('webhookConfig', '');
        let existing = { url: '', enabled: false, events: ['crawl_completed', 'crawl_failed'] };
        if (raw) {
            try {
                existing = { ...existing, ...JSON.parse(raw) };
            }
            catch { }
        }
        const updated = { ...existing, ...body };
        manager.store.setSetting('webhookConfig', JSON.stringify(updated));
        return { ok: true, config: updated };
    });
    app.post('/api/admin/webhooks/test', async (req, reply) => {
        const body = (req.body ?? {});
        if (!body.url)
            return reply.code(400).send({ error: 'url is required' });
        const testPayload = {
            event: 'test_ping',
            message: 'Call-a-Crawl Webhook Test Ping',
            timestamp: new Date().toISOString(),
            system: {
                node: os.hostname(),
                version: '0.9.1',
            },
        };
        const result = await dispatchWebhook(body.url, testPayload, body.secret);
        return result;
    });
    return app;
}
