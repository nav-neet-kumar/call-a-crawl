import { createHmac } from 'node:crypto';
/**
 * Calculates next ISO timestamp for a cron expression or preset.
 */
export function calculateNextRun(cronExpr, fromDate = new Date()) {
    const clean = cronExpr.trim().toLowerCase();
    const nowMs = fromDate.getTime();
    if (clean === 'hourly') return new Date(nowMs + 3600000).toISOString();
    if (['daily', '0 2 * * *', '0 0 * * *', 'weekly', '0 0 * * 0'].includes(clean)) {
        const next = new Date(fromDate);
        next.setUTCHours(clean.startsWith('0 0') ? 0 : 2, 0, 0, 0);
        const weekly = clean === 'weekly' || clean === '0 0 * * 0';
        while (next <= fromDate || (weekly && next.getUTCDay() !== 0)) next.setUTCDate(next.getUTCDate() + 1);
        return next.toISOString();
    }
    const match = clean.match(/^\*\/(\d+) \* \* \* \*$/);
    if (match && +match[1] >= 1 && +match[1] <= 59) return new Date(nowMs + +match[1] * 60000).toISOString();
    throw new Error('Unsupported schedule expression');
}
/**
 * Dispatches an event payload to a webhook destination.
 */
export async function dispatchWebhook(url, payload, secret) {
    const started = Date.now();
    try {
        const bodyStr = JSON.stringify(payload);
        const headers = {
            'content-type': 'application/json',
            'user-agent': 'Call-a-Crawl-Webhook/0.9.2 (Webline Cloud; +https://crawl.webline.cloud/)',
        };
        if (secret) {
            const signature = createHmac('sha256', secret).update(bodyStr).digest('hex');
            headers['x-callacrawl-signature'] = signature;
        }
        const res = await fetch(url, {
            method: 'POST',
            headers,
            body: bodyStr,
            signal: AbortSignal.timeout(10_000),
        });
        return { ok: res.ok, status: res.status, durationMs: Date.now() - started };
    }
    catch (err) {
        return { ok: false, error: err.message || String(err), durationMs: Date.now() - started };
    }
}
/**
 * Background Scheduler Runner daemon.
 */
export function trackScheduleRun(manager, id, crawlId) {
    void manager.waitFor(crawlId).then(() => {
        const s = manager.store.getSchedule(id);
        if (s?.lastCrawlId !== crawlId) return;
        const state = manager.store.getCrawl(crawlId)?.state;
        manager.store.updateScheduleRun(id, s.lastRunAt, s.nextRunAt, crawlId, state === 'completed' ? 'success' : state || 'failed');
    }).catch(() => {});
}
export class CrawlSchedulerRunner {
    manager;
    timer = null;
    running = false;
    constructor(manager) {
        this.manager = manager;
    }
    start(intervalMs = 30_000) {
        if (this.timer)
            return;
        this.timer = setInterval(() => this.tick(), intervalMs);
        if (typeof this.timer.unref === 'function')
            this.timer.unref();
        const initTimer = setTimeout(() => this.tick(), 2000);
        if (typeof initTimer.unref === 'function')
            initTimer.unref();
    }
    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }
    async tick() {
        if (this.running)
            return;
        this.running = true;
        try {
            const schedules = this.manager.store.listSchedules();
            const now = new Date();
            for (const s of schedules) {
                if (!s.enabled)
                    continue;
                let isDue = false;
                if (!s.nextRunAt) {
                    isDue = true;
                }
                else {
                    const nextMs = new Date(s.nextRunAt).getTime();
                    if (nextMs <= now.getTime()) {
                        isDue = true;
                    }
                }
                if (isDue) {
                    const nextRun = calculateNextRun(s.cronExpression, now);
                    if (s.lastCrawlId && this.manager.isRunning(s.lastCrawlId)) continue;
                    let crawlId = null;
                    const startUrl = s.startUrl;
                    // Prepare options
                    const options = {
                        ...s.options,
                        startUrl,
                        name: `${s.name} [📅 Scheduled ${now.toISOString().slice(0, 10)}]`,
                    };
                    try {
                        crawlId = await this.manager.start(options);
                        this.manager.store.updateScheduleRun(s.id, now.toISOString(), nextRun, crawlId, 'running');
                        trackScheduleRun(this.manager, s.id, crawlId);
                    }
                    catch (err) {
                        this.manager.store.updateScheduleRun(s.id, now.toISOString(), nextRun, crawlId, `error: ${err.message}`);
                    }
                }
            }
        }
        catch { }
        finally {
            this.running = false;
        }
    }
}
