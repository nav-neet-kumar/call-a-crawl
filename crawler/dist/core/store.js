import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS crawls(
  id TEXT PRIMARY KEY, options TEXT NOT NULL, state TEXT NOT NULL,
  created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT);
CREATE TABLE IF NOT EXISTS queue(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, crawl_id TEXT NOT NULL, url TEXT NOT NULL,
  depth INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', UNIQUE(crawl_id, url));
CREATE INDEX IF NOT EXISTS idx_queue_pending ON queue(crawl_id, status, depth, seq);
CREATE TABLE IF NOT EXISTS pages(
  crawl_id TEXT NOT NULL, url TEXT NOT NULL, depth INTEGER NOT NULL, status_code INTEGER,
  outcome TEXT NOT NULL, fetch_method TEXT NOT NULL, fallback_reason TEXT, data TEXT NOT NULL,
  PRIMARY KEY(crawl_id, url));
CREATE TABLE IF NOT EXISTS links(
  crawl_id TEXT NOT NULL, from_url TEXT NOT NULL, to_url TEXT NOT NULL, internal INTEGER NOT NULL,
  anchor_text TEXT, rel TEXT, target TEXT,
  PRIMARY KEY(crawl_id, from_url, to_url));
CREATE INDEX IF NOT EXISTS idx_links_to ON links(crawl_id, to_url);
CREATE TABLE IF NOT EXISTS assets(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  crawl_id TEXT NOT NULL,
  page_url TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  url TEXT NOT NULL,
  alt TEXT,
  width INTEGER,
  height INTEGER,
  loading TEXT,
  is_internal INTEGER NOT NULL,
  extra_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(crawl_id, asset_type);
CREATE INDEX IF NOT EXISTS idx_assets_page ON assets(crawl_id, page_url);
CREATE INDEX IF NOT EXISTS idx_assets_url ON assets(crawl_id, url);
CREATE TABLE IF NOT EXISTS forms(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  crawl_id TEXT NOT NULL,
  page_url TEXT NOT NULL,
  action TEXT NOT NULL,
  method TEXT NOT NULL,
  form_id TEXT,
  name TEXT,
  fields_json TEXT,
  has_csrf INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_forms_crawl ON forms(crawl_id);
CREATE INDEX IF NOT EXISTS idx_forms_page ON forms(crawl_id, page_url);
CREATE TABLE IF NOT EXISTS audit_findings(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  crawl_id TEXT NOT NULL,
  target_url TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  confidence REAL NOT NULL,
  evidence_json TEXT,
  recommendation TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_crawl ON audit_findings(crawl_id);
CREATE INDEX IF NOT EXISTS idx_audit_crawl_severity ON audit_findings(crawl_id, severity);
CREATE INDEX IF NOT EXISTS idx_audit_issue ON audit_findings(crawl_id, issue_id);
CREATE INDEX IF NOT EXISTS idx_audit_url ON audit_findings(crawl_id, target_url);
CREATE TABLE IF NOT EXISTS logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, crawl_id TEXT NOT NULL, ts TEXT NOT NULL,
  level TEXT NOT NULL, message TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_logs ON logs(crawl_id, id);
CREATE TABLE IF NOT EXISTS session_profiles(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  cookies_json TEXT NOT NULL,
  headers_json TEXT,
  storage_json TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_profiles_domain ON session_profiles(domain);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS network_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  crawl_id TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  method TEXT NOT NULL,
  url TEXT NOT NULL,
  status_code INTEGER,
  resource_type TEXT NOT NULL,
  engine TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_type TEXT,
  outcome TEXT NOT NULL,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_net_crawl ON network_logs(crawl_id, id);
CREATE INDEX IF NOT EXISTS idx_net_status ON network_logs(crawl_id, status_code);
CREATE INDEX IF NOT EXISTS idx_net_type ON network_logs(crawl_id, resource_type);
CREATE TABLE IF NOT EXISTS schedules(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  start_url TEXT NOT NULL,
  cron_expr TEXT NOT NULL,
  options_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  next_run_at TEXT,
  last_crawl_id TEXT,
  last_status TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedules_enabled_next ON schedules(enabled, next_run_at);
`;
export class Store {
    db;
    path;
    cache = new Map();
    queueCounts = new Map();
    constructor(path) {
        this.path = path;
        if (path !== ':memory:')
            mkdirSync(dirname(path), { recursive: true });
        this.db = new DatabaseSync(path);
        this.db.exec(SCHEMA);
        try {
            this.db.exec('ALTER TABLE links ADD COLUMN anchor_text TEXT;');
        }
        catch { }
        try {
            this.db.exec('ALTER TABLE links ADD COLUMN rel TEXT;');
        }
        catch { }
        try {
            this.db.exec('ALTER TABLE links ADD COLUMN target TEXT;');
        }
        catch { }
        try {
            this.db.exec('ALTER TABLE pages ADD COLUMN custom_label TEXT;');
        }
        catch { }
        try {
            this.db.exec('ALTER TABLE crawls ADD COLUMN name TEXT;');
        }
        catch { }
    }
    st(sql) {
        let s = this.cache.get(sql);
        if (!s) {
            s = this.db.prepare(sql);
            this.cache.set(sql, s);
        }
        return s;
    }
    all(sql, ...p) {
        return this.st(sql).all(...p);
    }
    one(sql, ...p) {
        return this.st(sql).get(...p);
    }
    run(sql, ...p) {
        this.st(sql).run(...p);
    }
    txDepth = 0;
    /** Re-entrant: only the outermost call opens and commits the SQLite transaction. */
    transaction(fn) {
        if (this.txDepth > 0)
            return fn();
        this.db.exec('BEGIN');
        this.txDepth++;
        try {
            const r = fn();
            this.db.exec('COMMIT');
            return r;
        }
        catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        finally {
            this.txDepth--;
        }
    }
    close() {
        this.db.close();
    }
    // ---- crawls ----
    createCrawl(id, options, state = 'pending') {
        this.run('INSERT INTO crawls(id, name, options, state, created_at) VALUES(?,?,?,?,?)', id, options.name || null, JSON.stringify(options), state, new Date().toISOString());
    }
    renameCrawl(id, name) {
        const c = this.getCrawl(id);
        if (!c)
            throw new Error('Crawl not found');
        c.options.name = name;
        this.run('UPDATE crawls SET name=?, options=? WHERE id=?', name, JSON.stringify(c.options), id);
    }
    toCrawl(r) {
        const options = JSON.parse(r.options);
        return {
            id: r.id,
            name: r.name || options.name || null,
            options,
            state: r.state,
            createdAt: r.created_at,
            startedAt: r.started_at ?? null,
            finishedAt: r.finished_at ?? null,
        };
    }
    getCrawl(id) {
        const r = this.one('SELECT * FROM crawls WHERE id = ?', id);
        return r ? this.toCrawl(r) : null;
    }
    listCrawls(limit = 50) {
        return this.all('SELECT * FROM crawls ORDER BY created_at DESC LIMIT ?', limit).map((r) => this.toCrawl(r));
    }
    setState(id, state) {
        const now = new Date().toISOString();
        if (state === 'running') {
            this.run('UPDATE crawls SET state=?, started_at=COALESCE(started_at, ?), finished_at=NULL WHERE id=?', state, now, id);
        }
        else if (state === 'pending') {
            this.run('UPDATE crawls SET state=? WHERE id=?', state, id);
        }
        else {
            this.run('UPDATE crawls SET state=?, finished_at=? WHERE id=?', state, now, id);
        }
    }
    /** On process start: any crawl left "running" was cut off. */
    markInterrupted() {
        this.run(`UPDATE crawls SET state='interrupted', finished_at=? WHERE state='running'`, new Date().toISOString());
    }
    deleteCrawl(id) {
        this.transaction(() => {
            this.run('DELETE FROM logs WHERE crawl_id=?', id);
            this.run('DELETE FROM links WHERE crawl_id=?', id);
            this.run('DELETE FROM assets WHERE crawl_id=?', id);
            this.run('DELETE FROM forms WHERE crawl_id=?', id);
            this.run('DELETE FROM audit_findings WHERE crawl_id=?', id);
            this.run('DELETE FROM pages WHERE crawl_id=?', id);
            this.run('DELETE FROM queue WHERE crawl_id=?', id);
            this.run('DELETE FROM crawls WHERE id=?', id);
            this.queueCounts.delete(id);
        });
    }
    clearFinishedCrawls() {
        const rows = this.all(`SELECT id FROM crawls WHERE state IN ('completed', 'failed', 'stopped', 'interrupted')`);
        for (const r of rows) {
            this.deleteCrawl(r.id);
        }
        return rows.length;
    }
    vacuum() {
        this.db.exec('PRAGMA optimize;');
        this.db.exec('VACUUM;');
    }
    getStorageStats() {
        const totalCrawls = this.one('SELECT COUNT(*) AS n FROM crawls')?.n ?? 0;
        const totalPages = this.one('SELECT COUNT(*) AS n FROM pages')?.n ?? 0;
        const totalLinks = this.one('SELECT COUNT(*) AS n FROM links')?.n ?? 0;
        const totalQueue = this.one('SELECT COUNT(*) AS n FROM queue')?.n ?? 0;
        let sizeBytes = 0;
        let walSizeBytes = 0;
        if (this.path !== ':memory:' && existsSync(this.path)) {
            try {
                sizeBytes = statSync(this.path).size;
            }
            catch {
                sizeBytes = 0;
            }
            try {
                const walPath = `${this.path}-wal`;
                if (existsSync(walPath)) {
                    walSizeBytes = statSync(walPath).size;
                }
            }
            catch {
                walSizeBytes = 0;
            }
        }
        return {
            path: this.path,
            sizeBytes,
            dbSizeBytes: sizeBytes,
            walSizeBytes,
            totalCrawls,
            totalPages,
            totalLinks,
            totalQueue,
        };
    }
    // ---- queue ----
    getQueueCount(crawlId) {
        let count = this.queueCounts.get(crawlId);
        if (count === undefined) {
            count = this.one('SELECT COUNT(*) AS n FROM queue WHERE crawl_id = ?', crawlId)?.n ?? 0;
            this.queueCounts.set(crawlId, count);
        }
        return count;
    }
    /** Returns true if newly queued. Respects the discovered-page cap. */
    enqueue(crawlId, url, depth, maxPages) {
        const count = this.getQueueCount(crawlId);
        if (count >= maxPages)
            return false;
        const res = this.st('INSERT OR IGNORE INTO queue(crawl_id, url, depth) VALUES(?,?,?)').run(crawlId, url, depth);
        if (Number(res.changes) > 0) {
            this.queueCounts.set(crawlId, count + 1);
            return true;
        }
        return false;
    }
    claim(crawlId) {
        const r = this.one(`SELECT seq, url, depth FROM queue WHERE crawl_id=? AND status='pending' ORDER BY depth, seq LIMIT 1`, crawlId);
        if (!r)
            return null;
        this.run(`UPDATE queue SET status='active' WHERE seq=?`, r.seq);
        return { url: r.url, depth: r.depth };
    }
    markDone(crawlId, url) {
        this.run(`UPDATE queue SET status='done' WHERE crawl_id=? AND url=?`, crawlId, url);
    }
    resetActive(crawlId) {
        this.run(`UPDATE queue SET status='pending' WHERE crawl_id=? AND status='active'`, crawlId);
    }
    pendingCount(crawlId) {
        return this.one(`SELECT COUNT(*) AS n FROM queue WHERE crawl_id=? AND status!='done'`, crawlId)?.n ?? 0;
    }
    // ---- pages & links ----
    savePage(crawlId, p) {
        this.run(`INSERT OR REPLACE INTO pages(crawl_id,url,depth,status_code,outcome,fetch_method,fallback_reason,data)
       VALUES(?,?,?,?,?,?,?,?)`, crawlId, p.url, p.depth, p.statusCode, p.outcome, p.fetchMethod, p.fallbackReason, JSON.stringify(p));
    }
    addLinks(crawlId, from, internal, external) {
        this.transaction(() => {
            for (const u of internal)
                this.run('INSERT OR IGNORE INTO links(crawl_id, from_url, to_url, internal) VALUES(?,?,?,1)', crawlId, from, u);
            for (const u of external)
                this.run('INSERT OR IGNORE INTO links(crawl_id, from_url, to_url, internal) VALUES(?,?,?,0)', crawlId, from, u);
        });
    }
    addDetailedLinks(crawlId, from, links) {
        this.transaction(() => {
            for (const l of links) {
                this.run(`INSERT OR REPLACE INTO links(crawl_id, from_url, to_url, internal, anchor_text, rel, target)
           VALUES(?,?,?,?,?,?,?)`, crawlId, from, l.toUrl, l.internal ? 1 : 0, l.anchorText ?? null, l.rel ?? null, l.target ?? null);
            }
        });
    }
    saveAssets(crawlId, pageUrl, assets) {
        this.transaction(() => {
            for (const img of assets.images) {
                this.run(`INSERT INTO assets(crawl_id, page_url, asset_type, url, alt, width, height, loading, is_internal, extra_json)
           VALUES(?,?, 'image', ?, ?, ?, ?, ?, ?, ?)`, crawlId, pageUrl, img.url, img.alt ?? null, img.width ?? null, img.height ?? null, img.loading ?? null, img.isInternal ? 1 : 0, img.extra ? JSON.stringify(img.extra) : null);
            }
            for (const s of assets.scripts) {
                this.run(`INSERT INTO assets(crawl_id, page_url, asset_type, url, alt, width, height, loading, is_internal, extra_json)
           VALUES(?,?, 'script', ?, NULL, NULL, NULL, NULL, ?, ?)`, crawlId, pageUrl, s.url, s.isInternal ? 1 : 0, s.extra ? JSON.stringify(s.extra) : null);
            }
            for (const c of assets.stylesheets) {
                this.run(`INSERT INTO assets(crawl_id, page_url, asset_type, url, alt, width, height, loading, is_internal, extra_json)
           VALUES(?,?, 'stylesheet', ?, NULL, NULL, NULL, NULL, ?, ?)`, crawlId, pageUrl, c.url, c.isInternal ? 1 : 0, c.extra ? JSON.stringify(c.extra) : null);
            }
            for (const f of assets.fonts) {
                this.run(`INSERT INTO assets(crawl_id, page_url, asset_type, url, alt, width, height, loading, is_internal, extra_json)
           VALUES(?,?, 'font', ?, NULL, NULL, NULL, NULL, ?, NULL)`, crawlId, pageUrl, f.url, f.isInternal ? 1 : 0);
            }
            for (const d of assets.documents) {
                this.run(`INSERT INTO assets(crawl_id, page_url, asset_type, url, alt, width, height, loading, is_internal, extra_json)
           VALUES(?,?, 'document', ?, ?, NULL, NULL, NULL, ?, ?)`, crawlId, pageUrl, d.url, d.alt ?? null, d.isInternal ? 1 : 0, d.extra ? JSON.stringify(d.extra) : null);
            }
            for (const form of assets.forms || []) {
                this.run(`INSERT INTO forms(crawl_id, page_url, action, method, form_id, name, fields_json, has_csrf)
           VALUES(?,?,?,?,?,?,?,?)`, crawlId, pageUrl, form.action, form.method, form.formId ?? null, form.name ?? null, JSON.stringify(form.fields), form.hasCsrf ? 1 : 0);
            }
        });
    }
    /**
     * Restores extracted assets (images, stylesheets, scripts, documents) and forms
     * from a .wcrawl bundle or database archive into the specified crawl.
     */
    restoreAssetsAndForms(crawlId, assets, forms) {
        this.transaction(() => {
            if (assets && assets.length > 0) {
                for (const a of assets) {
                    this.run(`INSERT INTO assets(crawl_id, page_url, asset_type, url, alt, width, height, loading, is_internal, extra_json)
             VALUES(?,?,?,?,?,?,?,?,?,?)`, crawlId, a.pageUrl, a.assetType, a.url, a.alt ?? null, a.width ?? null, a.height ?? null, a.loading ?? null, a.isInternal ? 1 : 0, a.extra ? JSON.stringify(a.extra) : null);
                }
            }
            if (forms && forms.length > 0) {
                for (const f of forms) {
                    this.run(`INSERT INTO forms(crawl_id, page_url, action, method, form_id, name, fields_json, has_csrf)
             VALUES(?,?,?,?,?,?,?,?)`, crawlId, f.pageUrl, f.action, f.method, f.formId ?? null, f.name ?? null, JSON.stringify(f.fields || []), f.hasCsrf ? 1 : 0);
                }
            }
        });
    }
    getDetailedInlinks(crawlId, toUrl) {
        return this.all('SELECT from_url, anchor_text, rel FROM links WHERE crawl_id=? AND to_url=?', crawlId, toUrl).map((r) => ({
            fromUrl: r.from_url,
            anchorText: r.anchor_text ?? null,
            rel: r.rel ?? null,
        }));
    }
    getDetailedOutlinks(crawlId, fromUrl) {
        return this.all('SELECT to_url, internal, anchor_text, rel, target FROM links WHERE crawl_id=? AND from_url=?', crawlId, fromUrl).map((r) => ({
            toUrl: r.to_url,
            internal: r.internal === 1,
            anchorText: r.anchor_text ?? null,
            rel: r.rel ?? null,
            target: r.target ?? null,
        }));
    }
    listLinks(crawlId, limit = 5000) {
        const rows = this.all('SELECT from_url, to_url, internal FROM links WHERE crawl_id=? LIMIT ?', crawlId, limit);
        return rows.map((r) => ({
            fromUrl: r.from_url,
            toUrl: r.to_url,
            internal: Boolean(r.internal),
        }));
    }
    getAssetsForPage(crawlId, pageUrl) {
        const rows = this.all('SELECT asset_type, url, alt, width, height, loading, is_internal, extra_json FROM assets WHERE crawl_id=? AND page_url=?', crawlId, pageUrl);
        const images = [];
        const scripts = [];
        const stylesheets = [];
        const fonts = [];
        const documents = [];
        for (const r of rows) {
            const rec = {
                pageUrl,
                assetType: r.asset_type,
                url: r.url,
                alt: r.alt,
                width: r.width,
                height: r.height,
                loading: r.loading,
                isInternal: r.is_internal === 1,
                extra: r.extra_json ? JSON.parse(r.extra_json) : null,
            };
            if (r.asset_type === 'image')
                images.push(rec);
            else if (r.asset_type === 'script')
                scripts.push(rec);
            else if (r.asset_type === 'stylesheet')
                stylesheets.push(rec);
            else if (r.asset_type === 'font')
                fonts.push(rec);
            else if (r.asset_type === 'document')
                documents.push(rec);
        }
        return { images, scripts, stylesheets, fonts, documents };
    }
    getFormsForPage(crawlId, pageUrl) {
        return this.all('SELECT action, method, form_id, name, fields_json, has_csrf FROM forms WHERE crawl_id=? AND page_url=?', crawlId, pageUrl)
            .map((r) => ({
            pageUrl,
            action: r.action,
            method: r.method,
            formId: r.form_id,
            name: r.name,
            fields: JSON.parse(r.fields_json || '[]'),
            hasCsrf: r.has_csrf === 1,
        }));
    }
    queryAssets(crawlId, opts = {}) {
        let sql = 'SELECT id, crawl_id, page_url, asset_type, url, alt, width, height, loading, is_internal, extra_json FROM assets WHERE crawl_id=?';
        const params = [crawlId];
        if (opts.type && opts.type !== 'all') {
            sql += ' AND asset_type=?';
            params.push(opts.type);
        }
        if (opts.isInternal !== undefined) {
            sql += ' AND is_internal=?';
            params.push(opts.isInternal ? 1 : 0);
        }
        if (opts.missingAltOnly) {
            sql += " AND asset_type='image' AND (alt IS NULL OR trim(alt) = '')";
        }
        if (opts.search) {
            sql += ' AND (url LIKE ? OR alt LIKE ? OR page_url LIKE ?)';
            const s = `%${opts.search.trim()}%`;
            params.push(s, s, s);
        }
        const total = this.one('SELECT COUNT(*) as n FROM assets WHERE crawl_id=?', crawlId)?.n ?? 0;
        const allMatching = this.all(sql + ' ORDER BY id ASC', ...params);
        const filtered = allMatching.length;
        const offset = Math.max(0, opts.offset ?? 0);
        const limit = Math.max(1, opts.limit ?? 500);
        const sliced = allMatching.slice(offset, offset + limit);
        const assets = sliced.map((r) => ({
            id: r.id,
            crawlId: r.crawl_id,
            pageUrl: r.page_url,
            assetType: r.asset_type,
            url: r.url,
            alt: r.alt,
            width: r.width,
            height: r.height,
            loading: r.loading,
            isInternal: r.is_internal === 1,
            extra: r.extra_json ? JSON.parse(r.extra_json) : null,
        }));
        return { assets, total, filtered };
    }
    queryForms(crawlId) {
        return this.all('SELECT id, crawl_id, page_url, action, method, form_id, name, fields_json, has_csrf FROM forms WHERE crawl_id=? ORDER BY id ASC', crawlId)
            .map((r) => ({
            id: r.id,
            crawlId: r.crawl_id,
            pageUrl: r.page_url,
            action: r.action,
            method: r.method,
            formId: r.form_id,
            name: r.name,
            fields: JSON.parse(r.fields_json || '[]'),
            hasCsrf: r.has_csrf === 1,
        }));
    }
    assetCounters(crawlId) {
        const totalImages = this.one("SELECT COUNT(*) as n FROM assets WHERE crawl_id=? AND asset_type='image'", crawlId)?.n ?? 0;
        const missingAlt = this.one("SELECT COUNT(*) as n FROM assets WHERE crawl_id=? AND asset_type='image' AND (alt IS NULL OR trim(alt) = '')", crawlId)?.n ?? 0;
        const totalScripts = this.one("SELECT COUNT(*) as n FROM assets WHERE crawl_id=? AND asset_type='script'", crawlId)?.n ?? 0;
        const totalStylesheets = this.one("SELECT COUNT(*) as n FROM assets WHERE crawl_id=? AND asset_type='stylesheet'", crawlId)?.n ?? 0;
        const totalDocuments = this.one("SELECT COUNT(*) as n FROM assets WHERE crawl_id=? AND asset_type='document'", crawlId)?.n ?? 0;
        const totalForms = this.one('SELECT COUNT(*) as n FROM forms WHERE crawl_id=?', crawlId)?.n ?? 0;
        return {
            totalImages,
            missingAlt,
            totalScripts,
            totalStylesheets,
            totalDocuments,
            totalForms,
        };
    }
    saveAuditFindings(crawlId, findings) {
        this.transaction(() => {
            this.run('DELETE FROM audit_findings WHERE crawl_id=?', crawlId);
            for (const f of findings) {
                this.run(`INSERT INTO audit_findings(crawl_id, target_url, issue_id, category, severity, confidence, evidence_json, recommendation, created_at)
           VALUES(?,?,?,?,?,?,?,?,?)`, crawlId, f.targetUrl, f.issueId, f.category, f.severity, f.confidence, f.evidence ? JSON.stringify(f.evidence) : null, f.recommendation, f.createdAt || new Date().toISOString());
            }
        });
    }
    getAuditFindings(crawlId, filter) {
        let sql = 'SELECT id, crawl_id, target_url, issue_id, category, severity, confidence, evidence_json, recommendation, created_at FROM audit_findings WHERE crawl_id=?';
        const params = [crawlId];
        if (filter?.category && filter.category !== 'all') {
            sql += ' AND category=?';
            params.push(filter.category);
        }
        if (filter?.severity && filter.severity !== 'all') {
            sql += ' AND severity=?';
            params.push(filter.severity);
        }
        if (filter?.issueId) {
            sql += ' AND issue_id=?';
            params.push(filter.issueId);
        }
        sql += ' ORDER BY id ASC';
        return this.all(sql, ...params).map((r) => ({
            id: r.id,
            crawlId: r.crawl_id,
            targetUrl: r.target_url,
            issueId: r.issue_id,
            category: r.category,
            severity: r.severity,
            confidence: r.confidence,
            evidence: r.evidence_json ? JSON.parse(r.evidence_json) : {},
            recommendation: r.recommendation,
            createdAt: r.created_at,
        }));
    }
    getAuditSummary(crawlId) {
        const all = this.getAuditFindings(crawlId);
        const evaluatedPages = this.one('SELECT COUNT(*) as n FROM pages WHERE crawl_id=?', crawlId)?.n ?? 0;
        const bySeverity = {
            critical: 0,
            high: 0,
            medium: 0,
            low: 0,
            info: 0,
        };
        const byCategory = {
            crawlability: 0,
            indexability: 0,
            content: 0,
            links: 0,
            security: 0,
        };
        let penalty = 0;
        for (const f of all) {
            if (bySeverity[f.severity] !== undefined)
                bySeverity[f.severity]++;
            if (byCategory[f.category] !== undefined)
                byCategory[f.category]++;
            if (f.severity === 'critical')
                penalty += 10;
            else if (f.severity === 'high')
                penalty += 5;
            else if (f.severity === 'medium')
                penalty += 2;
            else if (f.severity === 'low')
                penalty += 0.5;
        }
        const penaltyPerPage = evaluatedPages > 0 ? penalty / evaluatedPages : 0;
        const healthScore = evaluatedPages > 0
            ? Math.max(0, Math.min(100, Math.round(100 - penaltyPerPage * 8)))
            : 100;
        return {
            crawlId,
            healthScore: Math.min(100, Math.max(0, healthScore)),
            totalFindings: all.length,
            bySeverity,
            byCategory,
            evaluatedPages,
        };
    }
    compareAuditFindings(baseCrawlId, targetCrawlId) {
        const baseFindings = this.getAuditFindings(baseCrawlId);
        const targetFindings = this.getAuditFindings(targetCrawlId);
        const baseMap = new Map();
        for (const f of baseFindings) {
            baseMap.set(`${f.issueId}::${f.targetUrl}`, f);
        }
        const targetMap = new Map();
        for (const f of targetFindings) {
            targetMap.set(`${f.issueId}::${f.targetUrl}`, f);
        }
        const newIssues = [];
        const persistentIssues = [];
        const resolvedIssues = [];
        for (const [key, tf] of targetMap) {
            if (baseMap.has(key)) {
                persistentIssues.push(tf);
            }
            else {
                newIssues.push(tf);
            }
        }
        for (const [key, bf] of baseMap) {
            if (!targetMap.has(key)) {
                resolvedIssues.push(bf);
            }
        }
        return {
            baseCrawlId,
            targetCrawlId,
            newIssues,
            resolvedIssues,
            persistentIssues,
            summary: {
                newCount: newIssues.length,
                resolvedCount: resolvedIssues.length,
                persistentCount: persistentIssues.length,
                baseTotal: baseFindings.length,
                targetTotal: targetFindings.length,
            },
        };
    }
    compareCrawls(baseCrawlId, targetCrawlId) {
        const baseCrawl = this.getCrawl(baseCrawlId);
        const targetCrawl = this.getCrawl(targetCrawlId);
        const basePages = this.allPages(baseCrawlId);
        const targetPages = this.allPages(targetCrawlId);
        const basePageMap = new Map();
        for (const p of basePages)
            basePageMap.set(p.url, p);
        const targetPageMap = new Map();
        for (const p of targetPages)
            targetPageMap.set(p.url, p);
        const pagesDiff = [];
        let addedCount = 0;
        let removedCount = 0;
        let statusChangedCount = 0;
        let contentChangedCount = 0;
        let unchangedCount = 0;
        // Check target pages against base
        for (const [url, tp] of targetPageMap) {
            const bp = basePageMap.get(url);
            if (!bp) {
                addedCount++;
                pagesDiff.push({
                    url,
                    targetStatus: tp.statusCode,
                    targetTitle: tp.title,
                    changeType: 'added',
                });
            }
            else {
                const statusChanged = bp.statusCode !== tp.statusCode;
                const contentChanged = bp.title !== tp.title || bp.wordCount !== tp.wordCount;
                if (statusChanged) {
                    statusChangedCount++;
                    pagesDiff.push({
                        url,
                        baseStatus: bp.statusCode,
                        targetStatus: tp.statusCode,
                        baseTitle: bp.title,
                        targetTitle: tp.title,
                        changeType: 'status_changed',
                    });
                }
                else if (contentChanged) {
                    contentChangedCount++;
                    pagesDiff.push({
                        url,
                        baseStatus: bp.statusCode,
                        targetStatus: tp.statusCode,
                        baseTitle: bp.title,
                        targetTitle: tp.title,
                        changeType: 'content_changed',
                    });
                }
                else {
                    unchangedCount++;
                    pagesDiff.push({
                        url,
                        baseStatus: bp.statusCode,
                        targetStatus: tp.statusCode,
                        baseTitle: bp.title,
                        targetTitle: tp.title,
                        changeType: 'unchanged',
                    });
                }
            }
        }
        // Check base pages removed in target
        for (const [url, bp] of basePageMap) {
            if (!targetPageMap.has(url)) {
                removedCount++;
                pagesDiff.push({
                    url,
                    baseStatus: bp.statusCode,
                    baseTitle: bp.title,
                    changeType: 'removed',
                });
            }
        }
        const auditDiff = this.compareAuditFindings(baseCrawlId, targetCrawlId);
        const baseSummary = this.getAuditSummary(baseCrawlId);
        const targetSummary = this.getAuditSummary(targetCrawlId);
        const baseScore = baseSummary ? baseSummary.healthScore : 100;
        const targetScore = targetSummary ? targetSummary.healthScore : 100;
        return {
            baseCrawlId,
            targetCrawlId,
            baseCrawlName: baseCrawl?.name ?? baseCrawl?.options.startUrl,
            targetCrawlName: targetCrawl?.name ?? targetCrawl?.options.startUrl,
            summary: {
                baseTotalPages: basePages.length,
                targetTotalPages: targetPages.length,
                addedCount,
                removedCount,
                statusChangedCount,
                contentChangedCount,
                unchangedCount,
                baseScore,
                targetScore,
                scoreDelta: targetScore - baseScore,
            },
            pagesDiff,
            auditDiff,
        };
    }
    listPages(crawlId, offset = 0, limit = 500) {
        return this.all('SELECT data FROM pages WHERE crawl_id=? ORDER BY rowid LIMIT ? OFFSET ?', crawlId, limit, offset).map((r) => JSON.parse(r.data));
    }
    allPages(crawlId) {
        return this.listPages(crawlId, 0, 1_000_000);
    }
    getPage(crawlId, url) {
        const r = this.one('SELECT data FROM pages WHERE crawl_id=? AND url=?', crawlId, url);
        return r ? JSON.parse(r.data) : null;
    }
    getInlinks(crawlId, toUrl) {
        return this.all('SELECT from_url FROM links WHERE crawl_id=? AND to_url=?', crawlId, toUrl).map((r) => r.from_url);
    }
    getOutlinks(crawlId, fromUrl) {
        return this.all('SELECT to_url, internal FROM links WHERE crawl_id=? AND from_url=?', crawlId, fromUrl).map((r) => ({ to: r.to_url, internal: r.internal === 1 }));
    }
    getPageDetail(crawlId, url) {
        const page = this.getPage(crawlId, url);
        if (!page)
            return null;
        return {
            page,
            inlinks: this.getInlinks(crawlId, url),
            outlinks: this.getOutlinks(crawlId, url),
            detailedInlinks: this.getDetailedInlinks(crawlId, url),
            detailedOutlinks: this.getDetailedOutlinks(crawlId, url),
            assets: this.getAssetsForPage(crawlId, url),
            forms: this.getFormsForPage(crawlId, url),
        };
    }
    queryPages(crawlId, opts = {}) {
        const all = this.allPages(crawlId);
        let filtered = all;
        if (opts.search) {
            const q = opts.search.toLowerCase().trim();
            filtered = filtered.filter((p) => p.url.toLowerCase().includes(q) ||
                (p.title && p.title.toLowerCase().includes(q)) ||
                (p.description && p.description.toLowerCase().includes(q)) ||
                p.h1.some((h) => h.toLowerCase().includes(q)));
        }
        if (opts.statusCategory) {
            const cat = opts.statusCategory;
            if (cat === '2xx')
                filtered = filtered.filter((p) => (p.statusCode ?? 0) >= 200 && (p.statusCode ?? 0) < 300);
            else if (cat === '3xx')
                filtered = filtered.filter((p) => (p.statusCode ?? 0) >= 300 && (p.statusCode ?? 0) < 400);
            else if (cat === '4xx')
                filtered = filtered.filter((p) => (p.statusCode ?? 0) >= 400 && (p.statusCode ?? 0) < 500);
            else if (cat === '5xx')
                filtered = filtered.filter((p) => (p.statusCode ?? 0) >= 500 && (p.statusCode ?? 0) < 600);
        }
        else if (opts.statusCode !== undefined) {
            filtered = filtered.filter((p) => p.statusCode === opts.statusCode);
        }
        if (opts.outcome && opts.outcome !== 'all') {
            filtered = filtered.filter((p) => p.outcome === opts.outcome);
        }
        if (opts.fetchMethod && opts.fetchMethod !== 'all') {
            filtered = filtered.filter((p) => p.fetchMethod === opts.fetchMethod);
        }
        if (opts.depth !== undefined && opts.depth >= 0) {
            filtered = filtered.filter((p) => p.depth === opts.depth);
        }
        const sortBy = opts.sortBy || 'depth';
        const sortOrder = opts.sortOrder === 'desc' ? -1 : 1;
        filtered.sort((a, b) => {
            let vA = a[sortBy];
            let vB = b[sortBy];
            if (vA === null || vA === undefined)
                vA = '';
            if (vB === null || vB === undefined)
                vB = '';
            if (typeof vA === 'string')
                return vA.localeCompare(String(vB)) * sortOrder;
            return (Number(vA) - Number(vB)) * sortOrder;
        });
        const offset = Math.max(0, opts.offset ?? 0);
        const limit = Math.min(Math.max(1, opts.limit ?? 500), 10_000);
        const paged = filtered.slice(offset, offset + limit);
        return {
            pages: paged,
            total: all.length,
            filtered: filtered.length,
        };
    }
    allLinks(crawlId) {
        return this.all('SELECT from_url, to_url, internal FROM links WHERE crawl_id=?', crawlId).map((r) => ({ from: r.from_url, to: r.to_url, internal: r.internal === 1 }));
    }
    allQueue(crawlId) {
        return this.all('SELECT url, depth, status FROM queue WHERE crawl_id=? ORDER BY seq', crawlId);
    }
    findDuplicates(crawlId) {
        const pages = this.allPages(crawlId);
        const groups = new Map();
        for (const p of pages) {
            if (p.contentHash && p.statusCode === 200) {
                const list = groups.get(p.contentHash) ?? [];
                list.push(p.url);
                groups.set(p.contentHash, list);
            }
        }
        const result = [];
        for (const [hash, urls] of groups) {
            if (urls.length > 1) {
                result.push({ contentHash: hash, count: urls.length, urls });
            }
        }
        return result.sort((a, b) => b.count - a.count);
    }
    listRedirectChains(crawlId) {
        return this.allPages(crawlId)
            .filter((p) => p.redirectChain && p.redirectChain.length > 0)
            .map((p) => ({
            url: p.url,
            finalUrl: p.finalUrl,
            hops: p.redirectChain,
        }));
    }
    counters(crawlId) {
        const discovered = this.one('SELECT COUNT(*) AS n FROM queue WHERE crawl_id=?', crawlId)?.n ?? 0;
        const rows = this.all('SELECT outcome, COUNT(*) AS n FROM pages WHERE crawl_id=? GROUP BY outcome', crawlId);
        const byOutcome = {};
        let evaluated = 0;
        for (const r of rows) {
            byOutcome[r.outcome] = r.n;
            evaluated += r.n;
        }
        const success = (byOutcome.success ?? 0) + (byOutcome.non_html ?? 0);
        const skipped = byOutcome.skipped_robots ?? 0;
        const fallback = this.one('SELECT COUNT(*) AS n FROM pages WHERE crawl_id=? AND fallback_reason IS NOT NULL', crawlId)
            ?.n ?? 0;
        return { discovered, evaluated, success, error: evaluated - success - skipped, skipped, fallback, byOutcome };
    }
    // ---- logs ----
    log(crawlId, level, message) {
        this.run('INSERT INTO logs(crawl_id, ts, level, message) VALUES(?,?,?,?)', crawlId, new Date().toISOString(), level, message);
        this.run('DELETE FROM logs WHERE crawl_id=? AND id <= (SELECT MAX(id) FROM logs WHERE crawl_id=?) - 1000', crawlId, crawlId);
    }
    logs(crawlId, limit = 200) {
        return this.all('SELECT id, ts, level, message FROM logs WHERE crawl_id=? ORDER BY id DESC LIMIT ?', crawlId, limit).reverse();
    }
    allLogs(crawlId) {
        return this.logs(crawlId, 1000);
    }
    setPageCustomLabel(crawlId, url, label) {
        this.run('UPDATE pages SET custom_label=? WHERE crawl_id=? AND url=?', label, crawlId, url);
    }
    getPageCustomLabel(crawlId, url) {
        const r = this.one('SELECT custom_label FROM pages WHERE crawl_id=? AND url=?', crawlId, url);
        return r?.custom_label ?? null;
    }
    recordNetworkLog(record) {
        this.run(`INSERT INTO network_logs(crawl_id, timestamp, method, url, status_code, resource_type, engine, duration_ms, size_bytes, content_type, outcome, error)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, record.crawlId, record.timestamp, record.method, record.url, record.statusCode, record.resourceType, record.engine, record.durationMs, record.sizeBytes, record.contentType ?? null, record.outcome, record.error ?? null);
    }
    queryNetworkLogs(crawlId, opts = {}) {
        let sql = 'WHERE crawl_id = ?';
        const params = [crawlId];
        if (opts.statusCategory) {
            if (opts.statusCategory === '2xx')
                sql += ' AND status_code >= 200 AND status_code < 300';
            else if (opts.statusCategory === '3xx')
                sql += ' AND status_code >= 300 AND status_code < 400';
            else if (opts.statusCategory === '4xx')
                sql += ' AND status_code >= 400 AND status_code < 500';
            else if (opts.statusCategory === '5xx')
                sql += ' AND status_code >= 500 AND status_code < 600';
            else if (opts.statusCategory === 'blocked')
                sql += ' AND (status_code = 403 OR outcome = "challenge" OR outcome = "blocked")';
        }
        if (opts.resourceType && opts.resourceType !== 'all') {
            sql += ' AND resource_type = ?';
            params.push(opts.resourceType);
        }
        if (opts.search) {
            sql += ' AND url LIKE ?';
            params.push(`%${opts.search.trim()}%`);
        }
        const total = this.one(`SELECT COUNT(*) as n FROM network_logs ${sql}`, ...params)?.n ?? 0;
        const stats = this.one(`SELECT SUM(size_bytes) as totalBytes, AVG(duration_ms) as avgMs, SUM(CASE WHEN status_code >= 400 OR outcome != 'success' THEN 1 ELSE 0 END) as errCount FROM network_logs ${sql}`, ...params);
        const offset = Math.max(0, opts.offset ?? 0);
        const limit = Math.min(Math.max(1, opts.limit ?? 250), 5000);
        const rows = this.all(`SELECT * FROM network_logs ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
        return {
            logs: rows.map((r) => ({
                id: r.id,
                crawlId: r.crawl_id,
                timestamp: r.timestamp,
                method: r.method,
                url: r.url,
                statusCode: r.status_code,
                resourceType: r.resource_type,
                engine: r.engine,
                durationMs: r.duration_ms,
                sizeBytes: r.size_bytes,
                contentType: r.content_type,
                outcome: r.outcome,
                error: r.error,
            })),
            total,
            summary: {
                totalTransferredBytes: stats?.totalBytes || 0,
                avgDurationMs: Math.round(stats?.avgMs || 0),
                errorCount: stats?.errCount || 0,
            },
        };
    }
    clearNetworkLogs(crawlId) {
        this.run('DELETE FROM network_logs WHERE crawl_id = ?', crawlId);
    }
    exportNetworkLogsHar(crawlId) {
        const rows = this.all('SELECT * FROM network_logs WHERE crawl_id = ? ORDER BY id ASC', crawlId);
        const crawl = this.getCrawl(crawlId);
        return {
            log: {
                version: '1.2',
                creator: { name: 'Call-a-Crawl Network Engine', version: '0.9.0' },
                pages: [{
                        startedDateTime: crawl?.startedAt || new Date().toISOString(),
                        id: crawlId,
                        title: crawl?.name || crawl?.options.startUrl || crawlId,
                        pageTimings: { onContentLoad: -1, onLoad: -1 },
                    }],
                entries: rows.map((r) => ({
                    startedDateTime: r.timestamp,
                    time: r.duration_ms,
                    request: {
                        method: r.method,
                        url: r.url,
                        httpVersion: 'HTTP/1.1',
                        cookies: [],
                        headers: [],
                        queryString: [],
                        headersSize: -1,
                        bodySize: 0,
                    },
                    response: {
                        status: r.status_code ?? 0,
                        statusText: r.status_code === 200 ? 'OK' : r.outcome || 'Error',
                        httpVersion: 'HTTP/1.1',
                        cookies: [],
                        headers: r.content_type ? [{ name: 'content-type', value: r.content_type }] : [],
                        content: {
                            size: r.size_bytes,
                            mimeType: r.content_type || 'application/octet-stream',
                        },
                        redirectURL: '',
                        headersSize: -1,
                        bodySize: r.size_bytes,
                    },
                    cache: {},
                    timings: {
                        send: 0,
                        wait: r.duration_ms,
                        receive: 0,
                    },
                })),
            },
        };
    }
    exportNetworkLogsCsv(crawlId) {
        const rows = this.all('SELECT * FROM network_logs WHERE crawl_id = ? ORDER BY id ASC', crawlId);
        const headers = ['Timestamp', 'Method', 'URL', 'Status', 'Resource Type', 'Engine', 'Duration (ms)', 'Size (Bytes)', 'Content-Type', 'Outcome', 'Error'];
        const lines = [headers.join(',')];
        for (const r of rows) {
            lines.push([
                JSON.stringify(r.timestamp),
                JSON.stringify(r.method),
                JSON.stringify(r.url),
                r.status_code ?? '',
                JSON.stringify(r.resource_type),
                JSON.stringify(r.engine),
                r.duration_ms,
                r.size_bytes,
                JSON.stringify(r.content_type || ''),
                JSON.stringify(r.outcome),
                JSON.stringify(r.error || ''),
            ].join(','));
        }
        return lines.join('\n');
    }
    /**
     * Creates an atomic, transactionally consistent snapshot of the entire SQLite database
     * using SQLite's VACUUM INTO command, returns it as a Buffer.
     */
    exportDatabase() {
        if (this.path === ':memory:') {
            const tempPath = join(tmpdir(), `call-a-crawl-exp-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
            try {
                this.db.exec(`VACUUM INTO '${tempPath.replace(/'/g, "''")}';`);
                return readFileSync(tempPath);
            }
            finally {
                try {
                    unlinkSync(tempPath);
                }
                catch { }
            }
        }
        try {
            this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        }
        catch { }
        const tempPath = join(tmpdir(), `call-a-crawl-backup-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
        try {
            this.db.exec(`VACUUM INTO '${tempPath.replace(/'/g, "''")}';`);
            return readFileSync(tempPath);
        }
        finally {
            try {
                unlinkSync(tempPath);
            }
            catch { }
        }
    }
    /**
     * Safely imports a whole SQLite database file buffer, creating a backup of the current
     * database first and reconnecting the store.
     */
    importDatabase(buffer) {
        if (buffer.length < 16) {
            throw new Error('Invalid SQLite database file: file is too small');
        }
        const header = buffer.subarray(0, 16).toString('utf-8');
        if (!header.startsWith('SQLite format 3')) {
            throw new Error('Invalid SQLite database file: missing SQLite format 3 header');
        }
        if (this.path === ':memory:') {
            throw new Error('Cannot import physical database file into an in-memory test store');
        }
        // 1. Close current connection
        this.close();
        // 2. Backup existing database file
        if (existsSync(this.path)) {
            const backupPath = `${this.path}.bak.${Date.now()}`;
            try {
                copyFileSync(this.path, backupPath);
            }
            catch { }
            try {
                unlinkSync(`${this.path}-wal`);
            }
            catch { }
            try {
                unlinkSync(`${this.path}-shm`);
            }
            catch { }
        }
        // 3. Write imported buffer
        writeFileSync(this.path, buffer);
        // 4. Re-open connection
        this.db = new DatabaseSync(this.path);
        this.cache = new Map();
        this.db.exec(SCHEMA);
        try {
            this.db.exec('ALTER TABLE links ADD COLUMN anchor_text TEXT;');
        }
        catch { }
        try {
            this.db.exec('ALTER TABLE links ADD COLUMN rel TEXT;');
        }
        catch { }
        try {
            this.db.exec('ALTER TABLE links ADD COLUMN target TEXT;');
        }
        catch { }
        this.markInterrupted();
    }
    // ---- Session Profiles ----
    saveProfile(profile) {
        this.run(`INSERT INTO session_profiles(id, name, domain, cookies_json, headers_json, storage_json, user_agent, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name,
         domain=excluded.domain,
         cookies_json=excluded.cookies_json,
         headers_json=excluded.headers_json,
         storage_json=excluded.storage_json,
         user_agent=excluded.user_agent,
         updated_at=excluded.updated_at`, profile.id, profile.name, profile.domain, JSON.stringify(profile.cookies || []), profile.headers ? JSON.stringify(profile.headers) : null, profile.storageState ? JSON.stringify(profile.storageState) : null, profile.userAgent ?? null, profile.createdAt, profile.updatedAt);
    }
    getProfile(id) {
        const row = this.one('SELECT * FROM session_profiles WHERE id=?', id);
        if (!row)
            return null;
        return {
            id: row.id,
            name: row.name,
            domain: row.domain,
            cookies: JSON.parse(row.cookies_json || '[]'),
            headers: row.headers_json ? JSON.parse(row.headers_json) : {},
            storageState: row.storage_json ? JSON.parse(row.storage_json) : undefined,
            userAgent: row.user_agent ?? undefined,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    }
    listProfiles() {
        const rows = this.all('SELECT * FROM session_profiles ORDER BY updated_at DESC');
        return rows.map((row) => ({
            id: row.id,
            name: row.name,
            domain: row.domain,
            cookies: JSON.parse(row.cookies_json || '[]'),
            headers: row.headers_json ? JSON.parse(row.headers_json) : {},
            storageState: row.storage_json ? JSON.parse(row.storage_json) : undefined,
            userAgent: row.user_agent ?? undefined,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        }));
    }
    deleteProfile(id) {
        this.run('DELETE FROM session_profiles WHERE id=?', id);
    }
    findProfileForDomain(domain) {
        const cleanDomain = domain.toLowerCase().replace(/:\d+$/, '').trim();
        const rows = this.listProfiles();
        const exact = rows.find((p) => p.domain.toLowerCase() === cleanDomain);
        if (exact)
            return exact;
        const suffix = rows.find((p) => {
            const pDom = p.domain.toLowerCase().replace(/^www\./, '');
            const cDom = cleanDomain.replace(/^www\./, '');
            return cDom === pDom || cDom.endsWith('.' + pDom) || pDom.endsWith('.' + cDom);
        });
        return suffix ?? null;
    }
    getSetting(key, defaultValue = '') {
        const row = this.one('SELECT value FROM settings WHERE key=?', key);
        return row ? row.value : defaultValue;
    }
    setSetting(key, value) {
        this.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value);
    }
    getAllSettings() {
        const rows = this.all('SELECT key, value FROM settings');
        const res = {};
        for (const r of rows)
            res[r.key] = r.value;
        return res;
    }
    // --- Database Manager & Inspection Methods ---
    getTableOverview() {
        const tables = this.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC");
        const result = [];
        for (const t of tables) {
            const cols = this.all(`PRAGMA table_info("${t.name}")`);
            const countRow = this.one(`SELECT COUNT(*) as count FROM "${t.name}"`);
            result.push({
                name: t.name,
                rowCount: countRow?.count ?? 0,
                columns: cols,
            });
        }
        return result;
    }
    browseTable(table, offset = 0, limit = 50, search = '') {
        const validTables = this.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name);
        if (!validTables.includes(table)) {
            throw new Error(`Invalid table name: ${table}`);
        }
        const cols = this.all(`PRAGMA table_info("${table}")`);
        const colNames = cols.map((c) => c.name);
        let whereClause = '';
        const params = [];
        if (search.trim()) {
            const textCols = cols.filter((c) => /text|varchar|char|clob/i.test(c.type) || ['url', 'name', 'message', 'data', 'id', 'crawl_id'].includes(c.name));
            if (textCols.length > 0) {
                whereClause = ' WHERE ' + textCols.map((c) => `"${c.name}" LIKE ?`).join(' OR ');
                for (let i = 0; i < textCols.length; i++) {
                    params.push(`%${search.trim()}%`);
                }
            }
        }
        const countRow = this.one(`SELECT COUNT(*) as count FROM "${table}"${whereClause}`, ...params);
        const rows = this.all(`SELECT * FROM "${table}"${whereClause} LIMIT ? OFFSET ?`, ...params, limit, offset);
        return {
            columns: colNames,
            rows,
            totalCount: countRow?.count ?? 0,
        };
    }
    executeReadOnlyQuery(sql) {
        const trimmed = sql.trim().replace(/^;+|;+$/g, '').trim();
        if (!trimmed) {
            throw new Error('Query cannot be empty');
        }
        const firstWord = trimmed.split(/\s+/)[0]?.toUpperCase();
        if (!['SELECT', 'EXPLAIN', 'PRAGMA', 'WITH'].includes(firstWord || '')) {
            throw new Error('Only read-only SELECT, EXPLAIN, or PRAGMA queries are permitted.');
        }
        const blockedKeywords = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|ATTACH|DETACH|CREATE|REPLACE|VACUUM|REINDEX|TRUNCATE)\b/i;
        if (blockedKeywords.test(trimmed)) {
            throw new Error('Write operations (INSERT, UPDATE, DELETE, DROP, etc.) are strictly forbidden in read-only console.');
        }
        const t0 = Date.now();
        const rows = this.all(trimmed);
        const durationMs = Date.now() - t0;
        const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
        return {
            query: trimmed,
            columns,
            rows: rows.slice(0, 500),
            rowCount: rows.length,
            durationMs,
        };
    }
    // --- Snapshot & Disaster Recovery Methods ---
    createSnapshot() {
        const snapshotsDir = join(dirname(this.path), 'snapshots');
        if (!existsSync(snapshotsDir)) {
            mkdirSync(snapshotsDir, { recursive: true });
        }
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = `webcrawler-snapshot-${timestamp}.db`;
        const targetPath = join(snapshotsDir, filename);
        // Atomic SQLite VACUUM INTO
        this.run(`VACUUM INTO ?`, targetPath);
        const stats = statSync(targetPath);
        return {
            filename,
            sizeBytes: stats.size,
            createdAt: new Date().toISOString(),
        };
    }
    listSnapshots() {
        const snapshotsDir = join(dirname(this.path), 'snapshots');
        if (!existsSync(snapshotsDir))
            return [];
        const files = readdirSync(snapshotsDir).filter((f) => f.endsWith('.db'));
        return files
            .map((filename) => {
            const p = join(snapshotsDir, filename);
            const s = statSync(p);
            return {
                filename,
                sizeBytes: s.size,
                createdAt: s.mtime.toISOString(),
            };
        })
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    restoreSnapshot(filename) {
        const safeFilename = filename.replace(/[^a-zA-Z0-9_\-\.]/g, '');
        const snapshotsDir = join(dirname(this.path), 'snapshots');
        const sourcePath = join(snapshotsDir, safeFilename);
        if (!existsSync(sourcePath)) {
            throw new Error(`Snapshot file ${safeFilename} does not exist`);
        }
        const buffer = readFileSync(sourcePath);
        this.importDatabase(buffer);
    }
    // --- Stage 11: Crawl Scheduler Methods ---
    saveSchedule(s) {
        this.run(`INSERT INTO schedules(id, name, start_url, cron_expr, options_json, enabled, last_run_at, next_run_at, last_crawl_id, last_status, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name,
         start_url=excluded.start_url,
         cron_expr=excluded.cron_expr,
         options_json=excluded.options_json,
         enabled=excluded.enabled,
         last_run_at=excluded.last_run_at,
         next_run_at=excluded.next_run_at,
         last_crawl_id=excluded.last_crawl_id,
         last_status=excluded.last_status,
         updated_at=excluded.updated_at`, s.id, s.name, s.startUrl, s.cronExpression, JSON.stringify(s.options), s.enabled ? 1 : 0, s.lastRunAt ?? null, s.nextRunAt ?? null, s.lastCrawlId ?? null, s.lastStatus ?? null, s.createdAt, s.updatedAt);
    }
    getSchedule(id) {
        const row = this.one('SELECT * FROM schedules WHERE id=?', id);
        if (!row)
            return null;
        return {
            id: row.id,
            name: row.name,
            startUrl: row.start_url,
            cronExpression: row.cron_expr,
            options: JSON.parse(row.options_json || '{}'),
            enabled: row.enabled === 1,
            lastRunAt: row.last_run_at ?? undefined,
            nextRunAt: row.next_run_at ?? undefined,
            lastCrawlId: row.last_crawl_id ?? undefined,
            lastStatus: row.last_status ?? undefined,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    }
    listSchedules() {
        const rows = this.all('SELECT * FROM schedules ORDER BY created_at DESC');
        return rows.map((row) => ({
            id: row.id,
            name: row.name,
            startUrl: row.start_url,
            cronExpression: row.cron_expr,
            options: JSON.parse(row.options_json || '{}'),
            enabled: row.enabled === 1,
            lastRunAt: row.last_run_at ?? undefined,
            nextRunAt: row.next_run_at ?? undefined,
            lastCrawlId: row.last_crawl_id ?? undefined,
            lastStatus: row.last_status ?? undefined,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        }));
    }
    deleteSchedule(id) {
        this.run('DELETE FROM schedules WHERE id=?', id);
    }
    updateScheduleRun(id, lastRunAt, nextRunAt, crawlId, status) {
        this.run('UPDATE schedules SET last_run_at=?, next_run_at=?, last_crawl_id=?, last_status=?, updated_at=? WHERE id=?', lastRunAt, nextRunAt, crawlId, status, new Date().toISOString(), id);
    }
}
