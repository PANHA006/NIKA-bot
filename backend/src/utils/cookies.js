/**
 * Cookie helpers តូចៗ (គ្មាន dependency បន្ថែម)។
 */

export const ADMIN_COOKIE_NAME = 'nika_admin_token';

/**
 * អាន cookie តែមួយពី header `Cookie`។
 * @param {string|undefined} header
 * @param {string} name
 * @returns {string|null}
 */
export const parseCookie = (header, name) => {
  if (!header || typeof header !== 'string') return null;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
};

/**
 * បង្កើតតម្លៃ header `Set-Cookie`។
 * @param {string} name
 * @param {string} value
 * @param {{ maxAgeSeconds?: number, secure?: boolean, path?: string }} [options]
 */
export const serializeCookie = (name, value, { maxAgeSeconds, secure = false, path = '/' } = {}) => {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, 'HttpOnly', 'SameSite=Strict'];
  if (typeof maxAgeSeconds === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`);
  if (secure) parts.push('Secure');
  return parts.join('; ');
};

/** Cookie ត្រូវផ្ញើតែលើ HTTPS នៅ production (អាចបង្ខំបិទដោយ COOKIE_SECURE=false) */
export const isCookieSecure = () => {
  const override = (process.env.COOKIE_SECURE || '').trim().toLowerCase();
  if (override === 'true') return true;
  if (override === 'false') return false;
  return process.env.NODE_ENV === 'production';
};
