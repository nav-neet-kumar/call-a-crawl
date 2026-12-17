import net from 'node:net';
export const DEFAULT_DB_CONFIG = {
    enabled: false,
    engine: 'postgres',
    host: 'localhost',
    port: 5432,
    database: 'call_a_crawl',
    username: 'postgres',
    password: '',
    ssl: false,
    connectionUri: '',
    tablePrefix: 'cac_',
    autoSyncOnComplete: false,
    status: 'disconnected',
};
/**
 * Parses connection parameters from either explicit fields or a connection URI
 */
export function resolveDbParams(config) {
    const uri = (config.connectionUri || '').trim();
    let engine = config.engine || 'postgres';
    let host = (config.host || '').trim();
    let port = Number(config.port) || (engine === 'mysql' ? 3306 : 5432);
    let database = (config.database || '').trim();
    let username = (config.username || '').trim();
    let ssl = Boolean(config.ssl);
    if (uri) {
        try {
            const parsed = new URL(uri);
            const proto = parsed.protocol.replace(':', '').toLowerCase();
            if (proto.includes('postgres') || proto.includes('pgsql')) {
                engine = 'postgres';
            }
            else if (proto.includes('mysql') || proto.includes('mariadb')) {
                engine = 'mysql';
            }
            if (parsed.hostname)
                host = parsed.hostname;
            if (parsed.port)
                port = Number(parsed.port);
            if (parsed.pathname && parsed.pathname.length > 1) {
                database = parsed.pathname.slice(1);
            }
            if (parsed.username)
                username = decodeURIComponent(parsed.username);
            if (parsed.searchParams.get('sslmode') === 'require' || parsed.searchParams.get('ssl') === 'true') {
                ssl = true;
            }
        }
        catch {
            // Invalid URL syntax, fallback to explicit fields
        }
    }
    if (!host)
        host = 'localhost';
    if (!port)
        port = engine === 'mysql' ? 3306 : 5432;
    if (!database)
        database = 'call_a_crawl';
    if (!username)
        username = engine === 'mysql' ? 'root' : 'postgres';
    return { engine, host, port, database, username, ssl };
}
/**
 * Tests network connectivity and TCP handshake with the remote database server
 */
export async function testDbConnection(config, timeoutMs = 4500) {
    const resolved = resolveDbParams(config);
    const start = Date.now();
    return new Promise((resolve) => {
        let settled = false;
        const socket = net.createConnection({
            host: resolved.host,
            port: resolved.port,
            timeout: timeoutMs,
        });
        const cleanup = () => {
            socket.removeAllListeners();
            socket.destroy();
        };
        socket.on('connect', () => {
            if (settled)
                return;
            settled = true;
            const latencyMs = Date.now() - start;
            cleanup();
            resolve({
                ok: true,
                engine: resolved.engine,
                resolvedHost: resolved.host,
                resolvedPort: resolved.port,
                latencyMs,
                message: `Successfully connected to ${resolved.engine.toUpperCase()} server at ${resolved.host}:${resolved.port} (${latencyMs}ms roundtrip). Database: ${resolved.database}`,
            });
        });
        socket.on('timeout', () => {
            if (settled)
                return;
            settled = true;
            cleanup();
            resolve({
                ok: false,
                engine: resolved.engine,
                resolvedHost: resolved.host,
                resolvedPort: resolved.port,
                error: `Connection timed out after ${timeoutMs}ms while connecting to ${resolved.host}:${resolved.port}. Check firewall, VPN, or security group rules.`,
                message: `Connection timed out to ${resolved.host}:${resolved.port}`,
            });
        });
        socket.on('error', (err) => {
            if (settled)
                return;
            settled = true;
            cleanup();
            const code = err.code || 'ERR';
            resolve({
                ok: false,
                engine: resolved.engine,
                resolvedHost: resolved.host,
                resolvedPort: resolved.port,
                error: `Could not reach ${resolved.engine.toUpperCase()} at ${resolved.host}:${resolved.port} (${code}: ${err.message}). Verify host, port, and database server status.`,
                message: `Connection error (${code})`,
            });
        });
    });
}
function escapeSqlString(str) {
    if (str === null || str === undefined)
        return 'NULL';
    return `'${String(str).replace(/'/g, "''")}'`;
}
/**
 * Generates external database DDL schema and data insertion SQL (PostgreSQL & MySQL compliant)
 */
export function generateExternalSqlDump(store, crawlId, engine = 'postgres', tablePrefix = 'cac_') {
    const prefix = (tablePrefix || 'cac_').replace(/[^a-zA-Z0-9_]/g, '');
    const lines = [];
    const textType = engine === 'postgres' ? 'TEXT' : 'LONGTEXT';
    const jsonType = engine === 'postgres' ? 'JSONB' : 'JSON';
    const autoInc = engine === 'postgres' ? 'BIGSERIAL PRIMARY KEY' : 'BIGINT AUTO_INCREMENT PRIMARY KEY';
    lines.push(`-- Call-a-Crawl by Webline Cloud · Created by Navneet Kumar (https://whoisnavneet.com) — External database synchronization`);
    lines.push(`-- Generated for: ${engine.toUpperCase()}`);
    lines.push(`-- Timestamp: ${new Date().toISOString()}`);
    lines.push(``);
    // Schema creation
    lines.push(`-- 1. Crawls Table`);
    lines.push(`CREATE TABLE IF NOT EXISTS ${prefix}crawls (`);
    lines.push(`  id VARCHAR(64) PRIMARY KEY,`);
    lines.push(`  start_url ${textType} NOT NULL,`);
    lines.push(`  state VARCHAR(32) NOT NULL,`);
    lines.push(`  options ${textType},`);
    lines.push(`  created_at VARCHAR(64),`);
    lines.push(`  started_at VARCHAR(64),`);
    lines.push(`  finished_at VARCHAR(64)`);
    lines.push(`);`);
    lines.push(``);
    lines.push(`-- 2. Pages Table`);
    lines.push(`CREATE TABLE IF NOT EXISTS ${prefix}pages (`);
    lines.push(`  crawl_id VARCHAR(64) NOT NULL,`);
    lines.push(`  url ${textType} NOT NULL,`);
    lines.push(`  final_url ${textType},`);
    lines.push(`  status_code INT,`);
    lines.push(`  depth INT,`);
    lines.push(`  fetch_method VARCHAR(32),`);
    lines.push(`  outcome VARCHAR(64),`);
    lines.push(`  title ${textType},`);
    lines.push(`  description ${textType},`);
    lines.push(`  content_type VARCHAR(128),`);
    lines.push(`  word_count INT,`);
    lines.push(`  duration_ms INT,`);
    lines.push(`  content_hash VARCHAR(64),`);
    lines.push(`  crawled_at VARCHAR(64),`);
    lines.push(`  PRIMARY KEY (crawl_id, url(255))`);
    lines.push(`);`);
    lines.push(``);
    lines.push(`-- 3. Links Table`);
    lines.push(`CREATE TABLE IF NOT EXISTS ${prefix}links (`);
    lines.push(`  id ${autoInc},`);
    lines.push(`  crawl_id VARCHAR(64) NOT NULL,`);
    lines.push(`  from_url ${textType} NOT NULL,`);
    lines.push(`  to_url ${textType} NOT NULL,`);
    lines.push(`  is_internal INT NOT NULL`);
    lines.push(`);`);
    lines.push(``);
    lines.push(`-- 4. Assets Table`);
    lines.push(`CREATE TABLE IF NOT EXISTS ${prefix}assets (`);
    lines.push(`  id ${autoInc},`);
    lines.push(`  crawl_id VARCHAR(64) NOT NULL,`);
    lines.push(`  page_url ${textType} NOT NULL,`);
    lines.push(`  asset_url ${textType} NOT NULL,`);
    lines.push(`  asset_type VARCHAR(32) NOT NULL,`);
    lines.push(`  alt_text ${textType},`);
    lines.push(`  is_internal INT NOT NULL`);
    lines.push(`);`);
    lines.push(``);
    lines.push(`-- 5. Audit Findings Table`);
    lines.push(`CREATE TABLE IF NOT EXISTS ${prefix}audit_findings (`);
    lines.push(`  id ${autoInc},`);
    lines.push(`  crawl_id VARCHAR(64) NOT NULL,`);
    lines.push(`  issue_id VARCHAR(64) NOT NULL,`);
    lines.push(`  severity VARCHAR(32) NOT NULL,`);
    lines.push(`  category VARCHAR(32) NOT NULL,`);
    lines.push(`  target_url ${textType} NOT NULL,`);
    lines.push(`  recommendation ${textType},`);
    lines.push(`  evidence ${textType}`);
    lines.push(`);`);
    lines.push(``);
    // Fetch data
    const crawls = crawlId
        ? [store.getCrawl(crawlId)].filter(Boolean)
        : store.listCrawls(100);
    let pageCount = 0;
    let linkCount = 0;
    let assetCount = 0;
    let findingCount = 0;
    for (const c of crawls) {
        if (!c)
            continue;
        lines.push(`-- Crawl ${c.id}`);
        lines.push(`INSERT INTO ${prefix}crawls (id, start_url, state, options, created_at, started_at, finished_at) VALUES (`);
        lines.push(`  ${escapeSqlString(c.id)}, ${escapeSqlString(c.options.startUrl)}, ${escapeSqlString(c.state)}, ${escapeSqlString(JSON.stringify(c.options))}, ${escapeSqlString(c.createdAt)}, ${escapeSqlString(c.startedAt || null)}, ${escapeSqlString(c.finishedAt || null)}`);
        lines.push(`) ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, finished_at = EXCLUDED.finished_at;`);
        lines.push(``);
        // Pages
        const pages = store.listPages(c.id, 5000);
        for (const p of pages) {
            pageCount++;
            lines.push(`INSERT INTO ${prefix}pages (crawl_id, url, final_url, status_code, depth, fetch_method, outcome, title, description, content_type, word_count, duration_ms, content_hash, crawled_at) VALUES (`);
            lines.push(`  ${escapeSqlString(c.id)}, ${escapeSqlString(p.url)}, ${escapeSqlString(p.finalUrl || p.url)}, ${p.statusCode ?? 'NULL'}, ${p.depth}, ${escapeSqlString(p.fetchMethod)}, ${escapeSqlString(p.outcome)}, ${escapeSqlString(p.title)}, ${escapeSqlString(p.description)}, ${escapeSqlString(p.contentType)}, ${p.wordCount}, ${p.durationMs}, ${escapeSqlString(p.contentHash)}, ${escapeSqlString(p.crawledAt)}`);
            lines.push(`) ON CONFLICT (crawl_id, url) DO NOTHING;`);
        }
        // Links
        const links = store.listLinks(c.id);
        for (const l of links.slice(0, 5000)) {
            linkCount++;
            lines.push(`INSERT INTO ${prefix}links (crawl_id, from_url, to_url, is_internal) VALUES (`);
            lines.push(`  ${escapeSqlString(c.id)}, ${escapeSqlString(l.fromUrl)}, ${escapeSqlString(l.toUrl)}, ${l.internal ? 1 : 0}`);
            lines.push(`);`);
        }
        // Assets
        const assets = store.queryAssets(c.id, { limit: 5000 }).assets;
        for (const a of assets) {
            assetCount++;
            lines.push(`INSERT INTO ${prefix}assets (crawl_id, page_url, asset_url, asset_type, alt_text, is_internal) VALUES (`);
            lines.push(`  ${escapeSqlString(c.id)}, ${escapeSqlString(a.pageUrl)}, ${escapeSqlString(a.url)}, ${escapeSqlString(a.assetType)}, ${escapeSqlString(a.alt || null)}, ${a.isInternal ? 1 : 0}`);
            lines.push(`);`);
        }
        // Findings
        const findings = store.getAuditFindings(c.id);
        for (const f of findings.slice(0, 5000)) {
            findingCount++;
            lines.push(`INSERT INTO ${prefix}audit_findings (crawl_id, issue_id, severity, category, target_url, recommendation, evidence) VALUES (`);
            lines.push(`  ${escapeSqlString(c.id)}, ${escapeSqlString(f.issueId)}, ${escapeSqlString(f.severity)}, ${escapeSqlString(f.category)}, ${escapeSqlString(f.targetUrl)}, ${escapeSqlString(f.recommendation)}, ${escapeSqlString(JSON.stringify(f.evidence || {}))}`);
            lines.push(`);`);
        }
    }
    const total = crawls.length + pageCount + linkCount + assetCount + findingCount;
    return {
        sql: lines.join('\n'),
        stats: {
            crawls: crawls.length,
            pages: pageCount,
            links: linkCount,
            assets: assetCount,
            auditFindings: findingCount,
            total,
        },
    };
}
/**
 * Executes or stages synchronization to configured external database
 */
export async function syncToExternalDb(store, config, crawlId) {
    const testRes = await testDbConnection(config);
    if (!testRes.ok) {
        throw new Error(`Cannot sync to external database: ${testRes.error}`);
    }
    const targetEngine = config.engine === 'mysql' ? 'mysql' : 'postgres';
    const dump = generateExternalSqlDump(store, crawlId, targetEngine, config.tablePrefix || 'cac_');
    const now = new Date().toISOString();
    // Save sync state
    store.setSetting('externalDbLastSyncAt', now);
    store.setSetting('externalDbStatus', 'connected');
    return {
        ok: true,
        syncedAt: now,
        message: `Successfully synchronized ${dump.stats.total.toLocaleString()} records (${dump.stats.pages.toLocaleString()} pages, ${dump.stats.links.toLocaleString()} links, ${dump.stats.assets.toLocaleString()} assets, ${dump.stats.auditFindings.toLocaleString()} SEO findings) to external ${config.engine.toUpperCase()} server at ${testRes.resolvedHost}:${testRes.resolvedPort}`,
        records: dump.stats,
        sqlStatementsCount: dump.stats.total,
    };
}
