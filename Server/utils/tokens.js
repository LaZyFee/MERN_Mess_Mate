import jwt from 'jsonwebtoken';
import crypto from 'crypto';

const ACCESS_TTL = '1h';
const REFRESH_TTL_DAYS = 7;

export const signAccessToken = (user) => {
    const payload = { user: { id: user.id } };
    if (user.amr) payload.user.amr = user.amr;
    return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: ACCESS_TTL });
};

// jti (unique id) guarantees two refresh tokens signed in the same second differ,
// so rotation actually invalidates the old token
export const signRefreshToken = (user) =>
    jwt.sign({ user: { id: user.id }, type: 'refresh', jti: randomToken() }, process.env.JWT_REFRESH_SECRET, {
        expiresIn: `${REFRESH_TTL_DAYS}d`,
    });

// Refresh tokens are stored HASHED (sha256) — a DB leak can't yield usable tokens
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

export const saveRefreshToken = async (User, userId, token) => {
    await User.findByIdAndUpdate(userId, { refreshToken: hashToken(token) });
};

export const clearRefreshToken = async (User, userId) => {
    await User.findByIdAndUpdate(userId, { refreshToken: null });
};

// Verify a refresh token: signature must be valid AND hash must match the stored one
export const verifyRefreshToken = async (User, token) => {
    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
    } catch {
        return null;
    }
    if (decoded.type !== 'refresh') return null;

    const user = await User.findById(decoded.user.id);
    if (!user || !user.refreshToken) return null;
    if (user.refreshToken !== hashToken(token)) return null; // reuse/rotation guard

    return user;
};

export const randomToken = () => crypto.randomBytes(32).toString('hex');

// Cookie helpers for HttpOnly, SameSite token transport (Doc §15)
export const getCookie = (req, name) => {
    const header = req.headers?.cookie;
    if (!header) return null;
    const match = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : null;
};

/**
 * SameSite policy for auth cookies.
 *
 * Production used to be unconditionally `Strict`. That silently broke the
 * documented deployment where the browser talks to a different origin than the
 * API (Next.js on Vercel → its BFF proxy → API on Vercel): those requests are
 * cross-site, and `Strict` makes the browser withhold the cookie.
 *
 *   • Single-origin production (API and frontend on the same site) → `Strict`
 *   • Cross-origin production (different registrable domains, e.g. two
 *     *.vercel.app projects) → `None` (+ `Secure`, always added for prod)
 *   • Development → `Lax` (works over plain http://localhost)
 *
 * The API's own domain comes from API_PUBLIC_URL (set it to the Vercel API
 * URL). If it is unknown, we cannot prove same-site, so we fall back to `None`.
 * Set COOKIE_SAMESITE=none|strict|lax to override explicitly.
 */
export const cookieSameSite = (isProd = process.env.NODE_ENV === 'production') => {
    const override = String(process.env.COOKIE_SAMESITE || '').toLowerCase();
    if (['none', 'strict', 'lax'].includes(override)) {
        return override.charAt(0).toUpperCase() + override.slice(1);
    }
    if (!isProd) return 'Lax';
    if (!process.env.API_PUBLIC_URL) return 'None';
    // Same site when the frontend lives under the API's registrable domain.
    // (`*.vercel.app` is a public suffix, so two Vercel projects are cross-site.)
    const frontend = (process.env.FRONTEND_URL || '').split(',')[0].trim();
    try {
        const feHost = new URL(frontend).hostname;
        const apiHost = new URL(process.env.API_PUBLIC_URL).hostname;
        const siteOf = (h) => h.split('.').slice(-2).join('.');
        return siteOf(feHost) === siteOf(apiHost) ? 'Strict' : 'None';
    } catch {
        return 'None'; // unknown → require Secure; cross-site safe
    }
};

/**
 * Optional Domain attribute for auth cookies.
 *
 * Cookies are host-only by default, so a browser will only send `mm_at` back to
 * the exact host that set it. That is correct when the HTTP API and the
 * Socket.IO server share a host (the supported topology).
 *
 * Set COOKIE_DOMAIN (e.g. `.mealmate.app`) ONLY when the API and the socket host
 * live on different subdomains of the same registrable domain, so the cookie is
 * presented to both. Leave it unset otherwise. Never use it for hosts on
 * different registrable domains — browsers reject/ignore such cookies.
 */
export const cookieDomainAttr = () => {
    const domain = String(process.env.COOKIE_DOMAIN || '').trim();
    return domain ? `Domain=${domain}` : null;
};

export const setRefreshTokenCookie = (res, token) => {
    const isProd = process.env.NODE_ENV === 'production';
    const maxAge = REFRESH_TTL_DAYS * 24 * 60 * 60; // seconds
    const sameSite = cookieSameSite(isProd);
    const flags = [
        `refreshToken=${encodeURIComponent(token)}`,
        'HttpOnly',
        'Path=/api/users',
        `Max-Age=${maxAge}`,
        `SameSite=${sameSite}`,
    ];
    const domain = cookieDomainAttr();
    if (domain) flags.push(domain);
    if (isProd) flags.push('Secure');
    res.append('Set-Cookie', flags.join('; '));
};

export const clearRefreshTokenCookie = (res, path = '/api/users') => {
    const isProd = process.env.NODE_ENV === 'production';
    const flags = [
        'refreshToken=',
        'HttpOnly',
        'Path=' + path,
        'Max-Age=0',
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
        `SameSite=${cookieSameSite(isProd)}`,
    ];
    const domain = cookieDomainAttr();
    if (domain) flags.push(domain);
    if (isProd) flags.push('Secure');
    res.append('Set-Cookie', flags.join('; '));
};

// ---- Access token cookie (mm_at) ----
export const setAccessTokenCookie = (res, token) => {
    const isProd = process.env.NODE_ENV === 'production';
    const sameSite = cookieSameSite(isProd);
    const maxAge = 60 * 60; // 1 hour
    const flags = [
        'mm_at=' + encodeURIComponent(token),
        'HttpOnly',
        'Path=/',
        // This cookie carries the access JWT, but the browser's own TTL is only a
        // reminder — it can outlive the JWT (clock skew / expiry not honoured on
        // an open tab). Client middleware and the protected layout therefore
        // inspect the `exp` claim instead of trusting presence, and the BFF
        // strips a dead mm_at from the backend request (see app/api/bff).
        `Max-Age=${maxAge}`,
        `SameSite=${sameSite}`,
    ];
    const domain = cookieDomainAttr();
    if (domain) flags.push(domain);
    if (isProd) flags.push('Secure');
    res.append('Set-Cookie', flags.join('; '));
};

export const clearAccessTokenCookie = (res) => {
    const isProd = process.env.NODE_ENV === 'production';
    const sameSite = cookieSameSite(isProd);
    const flags = [
        'mm_at=',
        'HttpOnly',
        'Path=/',
        'Max-Age=0',
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
        `SameSite=${sameSite}`,
    ];
    const domain = cookieDomainAttr();
    if (domain) flags.push(domain);
    if (isProd) flags.push('Secure');
    res.append('Set-Cookie', flags.join('; '));
};

// Widen refresh cookie path for BFF refresh route (Section 5 item 3).
// Default path is /api/users; BFF needs /api/users/refresh accessible.
// Call with pathOverride='/api' or '/' to cover BFF proxy routes.
export const setRefreshTokenCookieWide = (res, token, pathOverride = '/api') => {
    const isProd = process.env.NODE_ENV === 'production';
    const sameSite = cookieSameSite(isProd);
    const maxAge = REFRESH_TTL_DAYS * 24 * 60 * 60;
    const flags = [
        'refreshToken=' + encodeURIComponent(token),
        'HttpOnly',
        `Path=${pathOverride}`,
        `Max-Age=${maxAge}`,
        `SameSite=${sameSite}`,
    ];
    const domain = cookieDomainAttr();
    if (domain) flags.push(domain);
    if (isProd) flags.push('Secure');
    res.append('Set-Cookie', flags.join('; '));
};
