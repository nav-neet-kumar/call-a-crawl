#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { exportCrawl, importBundle, parseUrlList } from './core/exporters.js';
import { CrawlManager } from './core/manager.js';
import { launchInteractiveLogin } from './core/profile.js';
import { Store } from './core/store.js';
import { buildServer } from './server.js';
const HELP = `call-a-crawl 0.9.1 — local-first hybrid website crawler & semantic extractor

Usage:
  call-a-crawl serve  [--port 3001] [--db <file>]
  call-a-crawl crawl  <url> [--max-pages 500] [--max-depth 5] [--concurrency 3] [--delay 0]
                            [--no-robots] [--user-agent <ua>] [--urls <file>] [--profile <id>] [--out <file>] [--db <file>]
  call-a-crawl list   [--db <file>]
  call-a-crawl export <crawl-id> <file.json|.csv|.jsonl|.md|.xlsx|.wcrawl|.graphml|.gexf> [--db <file>]
  call-a-crawl import <file.wcrawl> [--db <file>]
  call-a-crawl resume <crawl-id> [--out <file>] [--db <file>]

--urls imports a URL list (txt/csv, one per line) as extra same-origin seeds.
Default database: ./data/webcrawler.db (or $WEBCRAWLER_DB).`;
const FORMAT_BY_EXT = {
    '.json': 'json',
    '.csv': 'csv',
    '.jsonl': 'jsonl',
    '.wcrawl': 'wcrawl',
    '.md': 'markdown',
    '.markdown': 'markdown',
    '.xlsx': 'xlsx',
    '.graphml': 'graphml',
    '.gexf': 'gexf',
};
function die(msg) {
    console.error(msg);
    process.exit(1);
}
function writeExport(store, id, file) {
    const format = FORMAT_BY_EXT[extname(file).toLowerCase()];
    if (!format)
        die('Output file must end in .json, .csv, .jsonl, .md, .xlsx or .wcrawl');
    const out = exportCrawl(store, id, format);
    writeFileSync(file, out.body);
    console.log(`Exported ${format} → ${resolve(file)}`);
}
async function watch(manager, id) {
    let lastLog = 0;
    const timer = setInterval(() => {
        for (const l of manager.store.logs(id, 50)) {
            if (l.id > lastLog) {
                lastLog = l.id;
                console.log(`${l.ts.slice(11, 19)} ${l.message}`);
            }
        }
    }, 500);
    process.once('SIGINT', () => {
        console.log('\nStopping gracefully… (Ctrl+C again to force quit)');
        manager.stop(id);
        process.once('SIGINT', () => process.exit(130));
    });
    await manager.waitFor(id);
    clearInterval(timer);
    for (const l of manager.store.logs(id, 50))
        if (l.id > lastLog)
            console.log(`${l.ts.slice(11, 19)} ${l.message}`);
    const c = manager.store.counters(id);
    console.log(`\nDone. discovered=${c.discovered} evaluated=${c.evaluated} success=${c.success} error=${c.error} skipped=${c.skipped} fallback=${c.fallback}`);
}
async function main() {
    const [cmd, ...rest] = process.argv.slice(2);
    if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
        console.log(HELP);
        return;
    }
    const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
            host: { type: 'string' },
            port: { type: 'string' },
            db: { type: 'string' },
            tunnel: { type: 'boolean' },
            'allow-all-hosts': { type: 'boolean' },
            'max-pages': { type: 'string' },
            'max-depth': { type: 'string' },
            concurrency: { type: 'string' },
            delay: { type: 'string' },
            'no-robots': { type: 'boolean' },
            'user-agent': { type: 'string' },
            subdomains: { type: 'string' },
            retries: { type: 'string' },
            urls: { type: 'string' },
            profile: { type: 'string' },
            name: { type: 'string' },
            out: { type: 'string' },
        },
    });
    const store = new Store(values.db ?? process.env.WEBCRAWLER_DB ?? './data/webcrawler.db');
    const manager = new CrawlManager(store);
    const num = (s) => (s === undefined ? undefined : Number(s));
    switch (cmd) {
        case 'serve': {
            const port = Number(values.port ?? process.env.PORT ?? 3001);
            const host = values.host ?? process.env.HOST ?? '127.0.0.1';
            const allowAll = Boolean(values['allow-all-hosts']);
            const app = buildServer(manager, port, { allowAllHosts: allowAll, listenHost: host });
            await app.listen({ host, port });
            console.log(`Call-a-Crawl dashboard: http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port} (Bound to ${host})`);
            const shutdown = async () => {
                await manager.stopAll();
                await app.close();
                store.close();
                process.exit(0);
            };
            process.on('SIGINT', () => void shutdown());
            process.on('SIGTERM', () => void shutdown());
            return;
        }
        case 'crawl': {
            const url = positionals[0];
            if (!url)
                die('Usage: call-a-crawl crawl <url>');
            const seeds = values.urls ? parseUrlList(readFileSync(values.urls, 'utf8')) : [];
            const id = await manager
                .start({
                startUrl: url,
                maxPages: num(values['max-pages']),
                maxDepth: num(values['max-depth']),
                concurrency: num(values.concurrency),
                delayMs: num(values.delay),
                respectRobots: !values['no-robots'],
                userAgent: values['user-agent'],
                subdomainMode: values.subdomains || 'apex_www',
                maxRetries: num(values.retries),
                profileId: values.profile,
            }, seeds)
                .catch((e) => die(`Cannot start crawl: ${e.message}`));
            console.log(`Crawl ${id}`);
            await watch(manager, id);
            if (values.out)
                writeExport(store, id, values.out);
            break;
        }
        case 'resume': {
            const id = positionals[0];
            if (!id)
                die('Usage: call-a-crawl resume <crawl-id>');
            await manager.resume(id).catch((e) => die(e.message));
            await watch(manager, id);
            if (values.out)
                writeExport(store, id, values.out);
            break;
        }
        case 'list': {
            for (const c of store.listCrawls()) {
                const k = store.counters(c.id);
                console.log(`${c.id}  ${c.state.padEnd(11)} ${String(k.evaluated).padStart(5)}/${k.discovered}  ${c.options.startUrl}`);
            }
            break;
        }
        case 'export': {
            const [id, file] = positionals;
            if (!id || !file)
                die('Usage: call-a-crawl export <crawl-id> <file>');
            if (!store.getCrawl(id))
                die('Crawl not found');
            writeExport(store, id, file);
            break;
        }
        case 'import': {
            const file = positionals[0];
            if (!file)
                die('Usage: call-a-crawl import <file.wcrawl>');
            console.log(`Imported as crawl ${importBundle(store, readFileSync(file))}`);
            break;
        }
        case 'login': {
            let target = positionals[0];
            if (!target)
                die('Usage: call-a-crawl login <url> [--name <profile-name>]');
            if (!/^https?:\/\//i.test(target))
                target = 'https://' + target;
            const domain = new URL(target).hostname;
            console.log(`Opening browser window for ${target}...`);
            console.log('Complete your verification or sign-in in the browser window, then close it or wait.');
            const res = await launchInteractiveLogin(target, 180_000);
            const id = randomUUID();
            const profile = {
                id,
                name: values.name || `Login - ${domain}`,
                domain,
                cookies: res.cookies,
                headers: {},
                storageState: res.storageState,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            store.saveProfile(profile);
            console.log(`✅ Success! Captured ${res.cookies.length} cookies for ${domain}. Profile saved with ID: ${id}`);
            break;
        }
        default:
            die(`Unknown command: ${cmd}\n\n${HELP}`);
    }
    store.close();
}
main().catch((e) => die(e.message));
