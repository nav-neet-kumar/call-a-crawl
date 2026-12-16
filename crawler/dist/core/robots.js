import { httpFetch } from './fetchers.js';
function compile(pattern) {
    const anchored = pattern.endsWith('$');
    const body = (anchored ? pattern.slice(0, -1) : pattern)
        .split('*')
        .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
    return new RegExp('^' + body + (anchored ? '$' : ''));
}
export const allowAll = { allowed: () => true, sitemaps: [] };
export const disallowAll = { allowed: () => false, sitemaps: [] };
/** Parse robots.txt for one user agent (most specific matching group, else '*'). */
export function parseRobots(text, userAgent) {
    const groups = [];
    const sitemaps = [];
    let cur = null;
    let lastWasAgent = false;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/#.*/, '').trim();
        if (!line)
            continue;
        const i = line.indexOf(':');
        if (i < 0)
            continue;
        const key = line.slice(0, i).trim().toLowerCase();
        const value = line.slice(i + 1).trim();
        if (key === 'user-agent') {
            if (!cur || !lastWasAgent) {
                cur = { agents: [], rules: [] };
                groups.push(cur);
            }
            cur.agents.push(value.toLowerCase());
            lastWasAgent = true;
        }
        else if (key === 'allow' || key === 'disallow') {
            lastWasAgent = false;
            if (cur && value)
                cur.rules.push({ allow: key === 'allow', pattern: value, re: compile(value) });
        }
        else if (key === 'sitemap') {
            lastWasAgent = false;
            if (value)
                sitemaps.push(value);
        }
        else {
            lastWasAgent = false;
        }
    }
    const ua = userAgent.toLowerCase();
    let chosen = null;
    let bestLen = -1;
    for (const g of groups) {
        for (const a of g.agents) {
            if (a !== '*' && a.length > bestLen && ua.includes(a)) {
                chosen = g;
                bestLen = a.length;
            }
        }
    }
    if (!chosen)
        chosen = groups.find((g) => g.agents.includes('*')) ?? null;
    const rules = chosen?.rules ?? [];
    return {
        allowed(url) {
            let path;
            try {
                const u = new URL(url);
                path = u.pathname + u.search;
            }
            catch {
                return true;
            }
            let best = null;
            for (const r of rules) {
                if (!r.re.test(path))
                    continue;
                if (!best ||
                    r.pattern.length > best.pattern.length ||
                    (r.pattern.length === best.pattern.length && r.allow && !best.allow)) {
                    best = r;
                }
            }
            return best ? best.allow : true;
        },
        sitemaps,
    };
}
export async function fetchRobots(origin, userAgent) {
    const r = await httpFetch(`${origin}/robots.txt`, origin, userAgent, true);
    if (r.error || r.status === null)
        return allowAll;
    if (r.status >= 500)
        return disallowAll;
    if (r.status >= 400 || r.html === null)
        return allowAll;
    return parseRobots(r.html, userAgent);
}
