import { lookup } from 'node:dns/promises';
import net from 'node:net';
const STRIP_PARAMS = new Set([
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'utm_id',
    'fbclid',
    'gclid',
    'gclsrc',
    'dclid',
    'msclkid',
    'zanpid',
    '_ga',
    '_gl',
    'mc_cid',
    'mc_eid',
]);
/** Resolve against an optional base, drop fragment/credentials, strip tracking params, sort query, http(s) only. */
export function normalizeUrl(raw, base) {
    let u;
    try {
        u = new URL(raw, base);
    }
    catch {
        return null;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:')
        return null;
    u.hash = '';
    u.username = '';
    u.password = '';
    for (const key of [...u.searchParams.keys()]) {
        if (STRIP_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
            u.searchParams.delete(key);
        }
    }
    u.searchParams.sort();
    return u.href;
}
export function sameOrigin(a, b) {
    try {
        return new URL(a).origin === new URL(b).origin;
    }
    catch {
        return false;
    }
}
const TWO_PART_TLDS = new Set([
    'co.uk', 'org.uk', 'gov.uk', 'ac.uk',
    'com.au', 'net.au', 'org.au',
    'co.nz', 'net.nz',
    'co.jp', 'ne.jp',
    'co.in', 'net.in', 'org.in', 'gen.in',
    'com.br', 'net.br',
    'com.mx',
]);
export function getBaseDomain(hostname) {
    const parts = hostname.toLowerCase().split('.');
    if (parts.length <= 2)
        return hostname.toLowerCase();
    const lastTwo = parts.slice(-2).join('.');
    if (TWO_PART_TLDS.has(lastTwo) && parts.length >= 3) {
        return parts.slice(-3).join('.');
    }
    return parts.slice(-2).join('.');
}
export function isAllowedScope(targetUrl, startOrigin, mode = 'apex_www') {
    try {
        const target = new URL(targetUrl);
        const start = new URL(startOrigin);
        if (target.protocol !== 'http:' && target.protocol !== 'https:')
            return false;
        const tHost = target.hostname.toLowerCase();
        const sHost = start.hostname.toLowerCase();
        // 1. Exact hostname match
        if (tHost === sHost)
            return true;
        // 2. Apex <-> WWW equivalence
        if (mode === 'apex_www' || mode === 'all') {
            if (tHost === `www.${sHost}` || sHost === `www.${tHost}`) {
                return true;
            }
        }
        // 3. All subdomains on same registered base domain
        if (mode === 'all') {
            const tBase = getBaseDomain(tHost);
            const sBase = getBaseDomain(sHost);
            if (tBase && sBase && tBase === sBase) {
                return true;
            }
        }
        return false;
    }
    catch {
        return false;
    }
}
function isPrivateV4(ip) {
    const p = ip.split('.').map(Number);
    const [a, b] = [p[0] ?? 0, p[1] ?? 0];
    if (a === 0 || a === 10 || a === 127)
        return true;
    if (a === 100 && b >= 64 && b <= 127)
        return true;
    if (a === 169 && b === 254)
        return true;
    if (a === 172 && b >= 16 && b <= 31)
        return true;
    if (a === 192 && b === 168)
        return true;
    if (a === 192 && b === 0 && p[2] === 0)
        return true;
    if (a === 198 && (b === 18 || b === 19))
        return true;
    if (a >= 224)
        return true;
    return false;
}
export function isPrivateIp(ip) {
    const kind = net.isIP(ip);
    if (kind === 4)
        return isPrivateV4(ip);
    if (kind === 6) {
        const l = ip.toLowerCase();
        if (l === '::' || l === '::1')
            return true;
        if (l.startsWith('::ffff:')) {
            const dotted = l.slice(7);
            return net.isIPv4(dotted) ? isPrivateV4(dotted) : true;
        }
        if (/^f[cd]/.test(l))
            return true; // fc00::/7
        if (/^fe[89ab]/.test(l))
            return true; // fe80::/10
        return false;
    }
    return true; // not an IP: treat as unsafe
}
/** First-layer SSRF defence: reject local/private destinations (checked via DNS). */
export async function assertPublicTarget(url) {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        throw new Error('Only http and https URLs are supported');
    }
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
        throw new Error(`Blocked destination: ${host}`);
    }
    if (net.isIP(host)) {
        if (isPrivateIp(host))
            throw new Error(`Blocked private or reserved address: ${host}`);
        return;
    }
    let addrs;
    try {
        addrs = await lookup(host, { all: true });
    }
    catch {
        throw new Error(`Could not resolve host: ${host}`);
    }
    if (addrs.length === 0)
        throw new Error(`Could not resolve host: ${host}`);
    for (const a of addrs) {
        if (isPrivateIp(a.address)) {
            throw new Error(`Blocked: ${host} resolves to a private or reserved address`);
        }
    }
}
