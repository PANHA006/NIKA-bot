import crypto from 'node:crypto';

let fallbackSecret = null;

function getFallbackSecret() {
  if (!fallbackSecret) {
    fallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return fallbackSecret;
}

export function getAdminConfig() {
  const username = (process.env.ADMIN_USERNAME || 'admin').trim();
  const password = process.env.ADMIN_PASSWORD || '';
  const secret = process.env.ADMIN_TOKEN_SECRET || getFallbackSecret();
  const parsedTtl = Number(process.env.ADMIN_TOKEN_TTL_HOURS);
  const ttlHours = Number.isFinite(parsedTtl) && parsedTtl > 0 ? parsedTtl : 24;

  return {
    username,
    password,
    secret,
    ttlHours,
  };
}

/**
 * Compare two strings in constant time by hashing both to fixed-length SHA-256 digests.
 */
export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isAdminPasswordConfigured() {
  const { password } = getAdminConfig();
  return password.length > 0;
}

export function verifyAdminCredentials(username, password) {
  const config = getAdminConfig();
  if (!config.password) {
    return false;
  }
  return (
    timingSafeEqualStr(String(username || '').trim(), config.username) &&
    timingSafeEqualStr(String(password || ''), config.password)
  );
}

function signPayload(encodedPayload, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
}

export function createAdminToken(username, { ttlHours, nowMs = Date.now() } = {}) {
  const config = getAdminConfig();
  const effectiveTtlHours = ttlHours ?? config.ttlHours;
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.floor(effectiveTtlHours * 3600);

  const payload = {
    username,
    role: 'admin',
    iat,
    exp,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(encodedPayload, config.secret);

  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: new Date(exp * 1000).toISOString(),
    payload,
  };
}

export function verifyAdminToken(token, { nowMs = Date.now() } = {}) {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Missing token' };
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, error: 'Malformed token' };
  }

  const [encodedPayload, signature] = parts;
  const { secret } = getAdminConfig();
  const expectedSignature = signPayload(encodedPayload, secret);

  if (!timingSafeEqualStr(signature, expectedSignature)) {
    return { valid: false, error: 'Invalid signature' };
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    const nowSec = Math.floor(nowMs / 1000);
    if (!payload.exp || payload.exp <= nowSec) {
      return { valid: false, error: 'Token expired' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, error: 'Invalid payload' };
  }
}
