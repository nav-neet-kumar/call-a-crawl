import crypto from 'node:crypto';
import { chromium } from 'playwright';
import { normalizeUrl } from './url.js';
/**
 * Checks if raw text is encrypted cookies (OpenSSL/CryptoJS Salted__ format or JSON ciphertext)
 */
export function isEncryptedCookieString(input) {
    const text = input.trim();
    if (!text)
        return false;
    if (text.startsWith('U2FsdGVkX1') || text.startsWith('Salted__'))
        return true;
    if (text.startsWith('{') && text.endsWith('}')) {
        try {
            const obj = JSON.parse(text);
            if (obj.ciphertext || obj.ct || (typeof obj.data === 'string' && obj.data.startsWith('U2FsdGVkX1'))) {
                return true;
            }
        }
        catch { }
    }
    return false;
}
/**
 * OpenSSL EVP_BytesToKey key derivation (MD5) used by CryptoJS default
 */
function evpBytesToKey(password, salt, keyLen = 32, ivLen = 16) {
    let prev = Buffer.alloc(0);
    let total = Buffer.alloc(0);
    while (total.length < keyLen + ivLen) {
        const hash = crypto.createHash('md5');
        if (prev.length > 0)
            hash.update(prev);
        hash.update(Buffer.from(password, 'utf8'));
        hash.update(salt);
        prev = hash.digest();
        total = Buffer.concat([total, prev]);
    }
    return { key: total.subarray(0, keyLen), iv: total.subarray(keyLen, keyLen + ivLen) };
}
/**
 * Encrypts cookies into OpenSSL / CryptoJS Salted__ format (for testing and backup export)
 */
export function encryptCookieExport(plaintext, password) {
    const salt = crypto.randomBytes(8);
    const derived = evpBytesToKey(password, salt, 32, 16);
    const cipher = crypto.createCipheriv('aes-256-cbc', derived.key, derived.iv);
    const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from('Salted__', 'utf8'), salt, enc]).toString('base64');
}
/**
 * Decrypts password-protected cookie export (CryptoJS, OpenSSL, or JSON encrypted)
 */
export function decryptCookieExport(input, password) {
    if (!password) {
        throw new Error('Password is required to decrypt this cookie export');
    }
    const text = input.trim();
    let base64Cipher = text;
    // Check if wrapped in JSON
    if (text.startsWith('{') && text.endsWith('}')) {
        try {
            const obj = JSON.parse(text);
            if (typeof obj.data === 'string') {
                base64Cipher = obj.data.trim();
            }
            else if (obj.ct || obj.ciphertext) {
                const ctB64 = String(obj.ct || obj.ciphertext);
                const saltHex = String(obj.s || obj.salt || '');
                const ivHex = String(obj.iv || '');
                if (saltHex && ivHex) {
                    const salt = Buffer.from(saltHex, 'hex');
                    const iv = Buffer.from(ivHex, 'hex');
                    const ct = Buffer.from(ctB64, 'base64');
                    const key = crypto.pbkdf2Sync(password, salt, 10000, 32, 'sha256');
                    try {
                        const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
                        return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
                    }
                    catch { }
                }
                base64Cipher = ctB64;
            }
        }
        catch { }
    }
    let rawBuf;
    try {
        rawBuf = Buffer.from(base64Cipher, 'base64');
    }
    catch {
        throw new Error('Invalid cookie export ciphertext: not valid base64');
    }
    if (rawBuf.length < 16) {
        throw new Error('Ciphertext is too short to be a valid encrypted cookie export');
    }
    const prefix = rawBuf.subarray(0, 8).toString('utf8');
    if (prefix !== 'Salted__') {
        throw new Error('Unsupported cookie encryption format (expected Salted__ OpenSSL/CryptoJS envelope)');
    }
    const salt = rawBuf.subarray(8, 16);
    const cipherBytes = rawBuf.subarray(16);
    // Strategy 1: OpenSSL EVP_BytesToKey (MD5) - standard for CryptoJS AES.encrypt
    try {
        const derived = evpBytesToKey(password, salt, 32, 16);
        const decipher = crypto.createDecipheriv('aes-256-cbc', derived.key, derived.iv);
        const decrypted = Buffer.concat([decipher.update(cipherBytes), decipher.final()]).toString('utf8');
        if (decrypted && (decrypted.includes('[') || decrypted.includes('domain') || decrypted.includes('='))) {
            return decrypted;
        }
    }
    catch { }
    // Strategy 2: PBKDF2 (SHA-256)
    try {
        const derived = crypto.pbkdf2Sync(password, salt, 10000, 48, 'sha256');
        const key = derived.subarray(0, 32);
        const iv = derived.subarray(32, 48);
        const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
        const decrypted = Buffer.concat([decipher.update(cipherBytes), decipher.final()]).toString('utf8');
        if (decrypted)
            return decrypted;
    }
    catch { }
    throw new Error('Decryption failed: Incorrect cookie password or corrupted data.');
}
/**
 * Parses cookies from multiple formats:
 * 1. Password-encrypted string (OpenSSL / CryptoJS AES-256-CBC)
 * 2. JSON array (Cookie-Editor, EditThisCookie, Playwright)
 * 3. Netscape / cURL cookie file (.txt)
 * 4. Raw HTTP Cookie header string ("Cookie: a=b; c=d" or "a=b; c=d")
 */
export function parseCookies(input, fallbackDomain = '', password) {
    let text = input.trim();
    if (!text)
        return [];
    // Check if encrypted
    if (isEncryptedCookieString(text)) {
        if (!password) {
            throw new Error('This cookie export is password-encrypted. Please provide your decryption password.');
        }
        text = decryptCookieExport(text, password).trim();
    }
    else if (password && !text.startsWith('[') && !text.startsWith('#') && !text.startsWith('Cookie:')) {
        try {
            text = decryptCookieExport(text, password).trim();
        }
        catch {
            // If decryption fails and text was not marked as encrypted, continue
        }
    }
    // 1. Try JSON parsing
    if (text.startsWith('[') && text.endsWith(']')) {
        try {
            const arr = JSON.parse(text);
            if (Array.isArray(arr)) {
                return arr
                    .filter((c) => c && typeof c === 'object' && c.name && c.value !== undefined)
                    .map((c) => {
                    let domain = String(c.domain || fallbackDomain).trim();
                    if (domain.startsWith('.'))
                        domain = domain.slice(1);
                    return {
                        name: String(c.name).trim(),
                        value: String(c.value),
                        domain: domain || fallbackDomain,
                        path: c.path ? String(c.path) : '/',
                        expires: typeof c.expirationDate === 'number' ? Math.round(c.expirationDate) : typeof c.expires === 'number' ? Math.round(c.expires) : undefined,
                        httpOnly: Boolean(c.httpOnly),
                        secure: Boolean(c.secure),
                        sameSite: c.sameSite === 'Strict' || c.sameSite === 'strict' ? 'Strict' : c.sameSite === 'Lax' || c.sameSite === 'lax' ? 'Lax' : c.sameSite === 'None' || c.sameSite === 'no_restriction' ? 'None' : undefined,
                    };
                });
            }
        }
        catch {
            // Fall through to Netscape / Header
        }
    }
    // 2. Try Netscape format
    const lines = text.split(/\r?\n/);
    const netscapeCookies = [];
    let isNetscape = false;
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        if (trimmed.startsWith('# Netscape') || trimmed.startsWith('# HTTP Cookie')) {
            isNetscape = true;
            continue;
        }
        if (trimmed.startsWith('#'))
            continue;
        const parts = line.split('\t');
        if (parts.length >= 7) {
            isNetscape = true;
            let domain = parts[0].trim();
            if (domain.startsWith('.'))
                domain = domain.slice(1);
            const path = parts[2].trim() || '/';
            const secure = parts[3].trim().toUpperCase() === 'TRUE';
            const expires = parseInt(parts[4].trim(), 10) || undefined;
            const name = parts[5].trim();
            const value = parts[6].trim();
            if (name) {
                netscapeCookies.push({
                    name,
                    value,
                    domain: domain || fallbackDomain,
                    path,
                    secure,
                    expires,
                });
            }
        }
    }
    if (isNetscape && netscapeCookies.length > 0) {
        return netscapeCookies;
    }
    // 3. Raw Header string ("Cookie: foo=bar; baz=qux" or "foo=bar; baz=qux")
    const headerClean = text.replace(/^Cookie:\s*/i, '').trim();
    const pairs = headerClean.split(';');
    const headerCookies = [];
    for (const pair of pairs) {
        const idx = pair.indexOf('=');
        if (idx > 0) {
            const name = pair.slice(0, idx).trim();
            const value = pair.slice(idx + 1).trim();
            if (name) {
                headerCookies.push({
                    name,
                    value,
                    domain: fallbackDomain,
                    path: '/',
                });
            }
        }
    }
    return headerCookies;
}
/**
 * Matches cookies to target URL domain and path, formats them into a Cookie HTTP header.
 */
export function cookiesToHeader(cookies, targetUrl) {
    if (!cookies || cookies.length === 0)
        return '';
    let parsed;
    try {
        parsed = new URL(targetUrl);
    }
    catch {
        return '';
    }
    const hostname = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname || '/';
    const matched = cookies.filter((c) => {
        const cDomain = (c.domain || '').toLowerCase().replace(/^\./, '');
        if (!cDomain)
            return true; // matches all if unspecified
        // Domain matching: exact match or subdomain match
        const domainMatch = hostname === cDomain || hostname.endsWith('.' + cDomain);
        if (!domainMatch)
            return false;
        // Path matching
        const cPath = c.path || '/';
        return pathname.startsWith(cPath);
    });
    return matched.map((c) => `${c.name}=${c.value}`).join('; ');
}
/**
 * Converts CookieRecords into Playwright storageState cookies format.
 */
export function cookiesToStorageState(cookies, defaultUrl) {
    let fallbackDomain = '';
    try {
        fallbackDomain = new URL(defaultUrl).hostname;
    }
    catch { }
    return cookies.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain ? (c.domain.startsWith('.') ? c.domain : `.${c.domain}`) : `.${fallbackDomain}`,
        path: c.path || '/',
        expires: c.expires ?? -1,
        httpOnly: Boolean(c.httpOnly),
        secure: Boolean(c.secure),
        sameSite: c.sameSite ?? 'Lax',
    }));
}
/**
 * Interactive Login Window:
 * Launches a visible Chromium window on the desktop so the user can log in,
 * complete any MFA, 2FA, or human verification challenge naturally.
 * Once closed or upon reaching destination, captures cookies and storage state.
 */
export async function launchInteractiveLogin(targetUrl, timeoutMs = 180_000) {
    let validUrl = targetUrl.trim();
    if (!/^https?:\/\//i.test(validUrl)) {
        validUrl = 'https://' + validUrl;
    }
    const browser = await chromium.launch({
        headless: false, // Visible to user
        args: [
            '--start-maximized',
            '--window-size=1280,800',
            '--window-position=50,50',
            '--disable-blink-features=AutomationControlled',
            '--no-default-browser-check',
            '--no-first-run',
        ],
    });
    try {
        const context = await browser.newContext({
            viewport: null, // Full window
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        });
        const page = await context.newPage();
        await page.bringToFront().catch(() => undefined);
        // Navigate immediately without blocking on DOMContentLoaded (so window appears immediately even during challenge)
        page.goto(validUrl, { waitUntil: 'commit', timeout: 45_000 }).catch(() => undefined);
        // Wait until either:
        // 1. User closes the browser window (page or context 'close' event)
        // 2. Timeout expires
        await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(), timeoutMs);
            page.on('close', () => {
                clearTimeout(timer);
                resolve();
            });
            context.on('close', () => {
                clearTimeout(timer);
                resolve();
            });
        });
        // Capture cookies and full storage state before closing browser
        const rawCookies = await context.cookies().catch(() => []);
        const storageState = await context.storageState().catch(() => null);
        const cookies = rawCookies.map((c) => ({
            name: c.name,
            value: c.value,
            domain: c.domain.replace(/^\./, ''),
            path: c.path,
            expires: c.expires ? Math.round(c.expires) : undefined,
            httpOnly: c.httpOnly,
            secure: c.secure,
            sameSite: c.sameSite,
        }));
        return { cookies, storageState };
    }
    finally {
        await browser.close().catch(() => undefined);
    }
}
/**
 * Executes a pre-flight authentication verification test on a target URL using session credentials.
 * Checks whether the session allows access or gets redirected to a login/auth challenge.
 */
export async function testSessionAuth(profile, testUrl) {
    const t0 = Date.now();
    try {
        const validUrl = normalizeUrl(testUrl);
        if (!validUrl) {
            return {
                ok: false,
                status: null,
                latencyMs: 0,
                cookiesMatched: 0,
                headersSent: {},
                message: 'Invalid test URL provided (must be an http/https URL)',
                error: 'Invalid URL',
            };
        }
        const parsed = new URL(validUrl);
        const matchedCookies = profile.cookies ? profile.cookies.filter((c) => {
            const cDom = (c.domain || '').toLowerCase().replace(/^\./, '');
            const tDom = parsed.hostname.toLowerCase();
            return tDom === cDom || tDom.endsWith('.' + cDom);
        }) : [];
        const headers = { ...(profile.headers || {}) };
        const cookieHeader = cookiesToHeader(profile.cookies || [], validUrl);
        if (cookieHeader) {
            headers['cookie'] = cookieHeader;
        }
        if (profile.userAgent && !headers['user-agent']) {
            headers['user-agent'] = profile.userAgent;
        }
        const res = await fetch(validUrl, {
            method: 'GET',
            headers,
            redirect: 'manual',
            signal: AbortSignal.timeout(15_000),
        });
        const latencyMs = Date.now() - t0;
        const status = res.status;
        const location = res.headers.get('location') || undefined;
        let redirectedTo = undefined;
        if (location) {
            try {
                redirectedTo = new URL(location, validUrl).toString();
            }
            catch {
                redirectedTo = location;
            }
        }
        const isLoginRedirect = Boolean(redirectedTo &&
            /(login|signin|auth|session|challenge|verify)/i.test(redirectedTo));
        let ok = false;
        let message = '';
        if (status >= 200 && status < 300) {
            ok = true;
            message = `Session authenticated successfully (HTTP ${status} OK in ${latencyMs}ms)`;
        }
        else if (status >= 300 && status < 400) {
            if (isLoginRedirect) {
                ok = false;
                message = `Session invalid: Redirected to login portal (${redirectedTo}) [HTTP ${status}]`;
            }
            else {
                ok = true;
                message = `Redirected to ${redirectedTo} [HTTP ${status}] (Session credentials accepted)`;
            }
        }
        else if (status === 401) {
            ok = false;
            message = 'Access denied: HTTP 401 Unauthorized (Credentials missing or expired)';
        }
        else if (status === 403) {
            ok = false;
            message = 'Access forbidden: HTTP 403 Forbidden (Insufficient permissions or session challenge)';
        }
        else {
            ok = false;
            message = `Server responded with HTTP ${status}`;
        }
        return {
            ok,
            status,
            redirectedTo,
            latencyMs,
            cookiesMatched: matchedCookies.length,
            headersSent: { ...headers, cookie: cookieHeader ? `${matchedCookies.length} cookies attached` : 'none' },
            message,
        };
    }
    catch (err) {
        return {
            ok: false,
            status: null,
            latencyMs: Date.now() - t0,
            cookiesMatched: 0,
            headersSent: {},
            message: `Connection failed: ${err.message || 'Unknown network error'}`,
            error: err.message || String(err),
        };
    }
}
