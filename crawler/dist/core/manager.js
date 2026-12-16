import { randomUUID } from 'node:crypto';
import { runTechnicalAudit } from './auditor.js';
import { CrawlEngine } from './engine.js';
import { PlaywrightFetcher } from './fetchers.js';
import { GraphDataService } from './graph.js';
import { LIMITS, } from './types.js';
import { assertPublicTarget, isAllowedScope, normalizeUrl } from './url.js';
import { dispatchWebhook } from './scheduler.js';
export const defaultBrowserFactory = (o, profile) => new PlaywrightFetcher(o.userAgent, new URL(o.startUrl).origin, o.subdomainMode, profile?.cookies, profile?.storageState, profile?.headers);
function clamp(v, def, min, max) {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : def;
    return Math.min(max, Math.max(min, n));
}
export class CrawlManager {
    store;
    running = new Map();
    makeBrowser;
    allowPrivate;
    graph;
    constructor(store, options = {}) {
        this.store = store;
        this.makeBrowser = options.makeBrowser ?? defaultBrowserFactory;
        this.allowPrivate = options.allowPrivateNetwork ?? false;
        this.graph = new GraphDataService(store);
        store.markInterrupted();
    }
    /** Validate, persist and start a crawl. Seed URLs (same origin only) join the queue at depth 0. */
    async start(input, seedUrls = []) {
        const startUrl = normalizeUrl(String(input.startUrl ?? '').trim());
        if (!startUrl)
            throw new Error('A valid http or https start URL is required');
        if (!this.allowPrivate)
            await assertPublicTarget(startUrl);
        const options = {
            startUrl,
            maxPages: clamp(input.maxPages, LIMITS.defaultMaxPages, 1, LIMITS.hardMaxPages),
            maxDepth: clamp(input.maxDepth, LIMITS.defaultMaxDepth, 0, LIMITS.hardMaxDepth),
            concurrency: clamp(input.concurrency, LIMITS.defaultConcurrency, 1, LIMITS.hardConcurrency),
            delayMs: clamp(input.delayMs, 0, 0, LIMITS.maxDelayMs),
            respectRobots: input.respectRobots ?? true,
            userAgent: (input.userAgent ?? '').trim().slice(0, 300) || 'WebCrawler/0.1 (+local; respects robots.txt)',
            subdomainMode: input.subdomainMode ?? 'apex_www',
            maxRetries: clamp(input.maxRetries ?? 2, 2, 0, 5),
            allowPrivateNetwork: this.allowPrivate,
            enableExtractionQuality: Boolean(input.enableExtractionQuality),
            profileId: input.profileId ? String(input.profileId) : undefined,
            enableCookieFallback: input.enableCookieFallback !== undefined ? Boolean(input.enableCookieFallback) : undefined,
            minJitterMs: typeof input.minJitterMs === 'number' ? Math.max(0, input.minJitterMs) : 1,
            maxJitterMs: typeof input.maxJitterMs === 'number' ? Math.max(1, input.maxJitterMs) : 100,
            name: input.name ? String(input.name).trim() : undefined,
            customRules: Array.isArray(input.customRules) ? input.customRules : undefined,
            webhookUrl: input.webhookUrl ? String(input.webhookUrl).trim() : undefined,
        };
        const id = randomUUID();
        this.store.createCrawl(id, options);
        this.store.enqueue(id, startUrl, 0, options.maxPages);
        let skipped = 0;
        for (const raw of seedUrls) {
            const n = normalizeUrl(raw.trim());
            if (n && isAllowedScope(n, startUrl, options.subdomainMode))
                this.store.enqueue(id, n, 0, options.maxPages);
            else
                skipped++;
        }
        if (skipped)
            this.store.log(id, 'warn', `${skipped} imported URL(s) ignored (invalid or different origin)`);
        this.launch(id);
        return id;
    }
    launch(id) {
        const crawl = this.store.getCrawl(id);
        if (!crawl)
            throw new Error('Crawl not found');
        if (this.running.has(id))
            throw new Error('Crawl is already running');
        this.store.resetActive(id);
        this.store.setState(id, 'running');
        const engine = new CrawlEngine(this.store, id, crawl.options, this.makeBrowser);
        const done = engine
            .run()
            .then((state) => {
            this.store.setState(id, state);
            this.notifyWebhook(id, state, crawl.options);
        })
            .catch((e) => {
            this.store.log(id, 'error', `Crawl failed: ${e.message}`);
            this.store.setState(id, 'failed');
            this.notifyWebhook(id, 'failed', crawl.options, e.message);
        })
            .finally(() => {
            this.running.delete(id);
        });
        this.running.set(id, { engine, done });
    }
    async notifyWebhook(id, state, options, error) {
        try {
            const raw = this.store.getSetting('webhookConfig', '');
            let config = null;
            if (raw) {
                try {
                    config = JSON.parse(raw);
                }
                catch { }
            }
            const targetUrl = options.webhookUrl || config?.url;
            if (!targetUrl)
                return;
            if (config && !config.enabled && !options.webhookUrl)
                return;
            const counters = this.store.counters(id);
            const auditSummary = this.store.getAuditSummary(id);
            const payload = {
                event: state === 'completed' ? 'crawl_completed' : 'crawl_failed',
                crawlId: id,
                startUrl: options.startUrl,
                name: options.name || options.startUrl,
                state,
                counters,
                healthScore: auditSummary?.healthScore ?? 100,
                totalFindings: auditSummary?.totalFindings ?? 0,
                error: error || null,
                timestamp: new Date().toISOString(),
            };
            await dispatchWebhook(targetUrl, payload, config?.secret);
        }
        catch { }
    }
    stop(id) {
        const r = this.running.get(id);
        if (!r)
            return false;
        r.engine.stop();
        this.store.setState(id, 'stopped');
        return true;
    }
    delete(id) {
        if (this.running.has(id)) {
            this.stop(id);
        }
        this.store.deleteCrawl(id);
    }
    async resume(id) {
        const crawl = this.store.getCrawl(id);
        if (!crawl)
            throw new Error('Crawl not found');
        if (crawl.state === 'running' || this.running.has(id))
            throw new Error('Crawl is already running');
        if (crawl.state === 'completed')
            throw new Error('Crawl already completed');
        // Imported bundles are untrusted input: re-check the target before crawling.
        if (!this.allowPrivate)
            await assertPublicTarget(crawl.options.startUrl);
        this.launch(id);
    }
    isRunning(id) {
        return this.running.has(id);
    }
    hasRunning() {
        return this.running.size > 0;
    }
    /** Resolves when the crawl's current run has finished. */
    async waitFor(id) {
        await this.running.get(id)?.done;
    }
    async stopAll() {
        for (const id of this.running.keys())
            this.stop(id);
        await Promise.all([...this.running.values()].map((r) => r.done));
    }
    detail(id, offset = 0, limit = 500) {
        const crawl = this.store.getCrawl(id);
        if (!crawl)
            return null;
        return {
            crawl,
            counters: this.store.counters(id),
            pages: this.store.listPages(id, offset, limit),
            logs: this.store.logs(id, 200),
        };
    }
    pageDetail(id, url) {
        return this.store.getPageDetail(id, url);
    }
    queryPages(id, opts) {
        return this.store.queryPages(id, opts);
    }
    queryAssets(id, opts) {
        return this.store.queryAssets(id, opts);
    }
    queryForms(id) {
        return this.store.queryForms(id);
    }
    assetCounters(id) {
        return this.store.assetCounters(id);
    }
    runAudit(id) {
        const findings = runTechnicalAudit(this.store, id);
        this.store.saveAuditFindings(id, findings);
        return findings;
    }
    getAuditFindings(id, filter) {
        return this.store.getAuditFindings(id, filter);
    }
    getAuditSummary(id) {
        return this.store.getAuditSummary(id);
    }
    compareAudits(baseCrawlId, targetCrawlId) {
        return this.store.compareAuditFindings(baseCrawlId, targetCrawlId);
    }
    compareCrawls(baseCrawlId, targetCrawlId) {
        return this.store.compareCrawls(baseCrawlId, targetCrawlId);
    }
    // --- Stage 7: Graph Engine Service Methods ---
    getInternalLinkGraph(id) {
        return this.graph.buildInternalLinkGraph(id);
    }
    getCrawlHierarchyTree(id) {
        return this.graph.buildHierarchyTree(id);
    }
    getOrphanReport(id) {
        return this.graph.getOrphanReport(id);
    }
    getBrokenLinkClusters(id) {
        return this.graph.getBrokenLinkClusters(id);
    }
    compareGraphs(baseCrawlId, targetCrawlId) {
        return this.graph.compareGraphs(baseCrawlId, targetCrawlId);
    }
    exportDatabase() {
        return this.store.exportDatabase();
    }
    importDatabase(buffer) {
        if (this.running.size > 0) {
            throw new Error('Cannot import database while a crawl is actively running. Stop active crawls first.');
        }
        this.store.importDatabase(buffer);
    }
}
