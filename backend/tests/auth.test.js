import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  createAdminToken,
  verifyAdminCredentials,
  verifyAdminToken,
} from '../src/services/authService.js';
import { createApiApp } from '../src/api/server.js';

const ORIGINAL_ENV = {
  ADMIN_USERNAME: process.env.ADMIN_USERNAME,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  ADMIN_TOKEN_SECRET: process.env.ADMIN_TOKEN_SECRET,
  ADMIN_TOKEN_TTL_HOURS: process.env.ADMIN_TOKEN_TTL_HOURS,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

describe('authService unit tests', () => {
  beforeEach(() => {
    process.env.ADMIN_USERNAME = 'admin';
    process.env.ADMIN_PASSWORD = 'super-secret-password';
    process.env.ADMIN_TOKEN_SECRET = 'unit-test-secret-key';
    process.env.ADMIN_TOKEN_TTL_HOURS = '24';
  });

  afterEach(() => {
    restoreEnv();
  });

  it('rejects credentials when ADMIN_PASSWORD is not configured', () => {
    process.env.ADMIN_PASSWORD = '';
    assert.equal(verifyAdminCredentials('admin', ''), false);
    assert.equal(verifyAdminCredentials('admin', 'anything'), false);
  });

  it('validates matching username and password', () => {
    assert.equal(verifyAdminCredentials('admin', 'super-secret-password'), true);
    assert.equal(verifyAdminCredentials(' admin ', 'super-secret-password'), true);
    assert.equal(verifyAdminCredentials('other', 'super-secret-password'), false);
    assert.equal(verifyAdminCredentials('admin', 'wrong-password'), false);
  });

  it('creates and verifies a valid token', () => {
    const nowMs = 1_700_000_000_000;
    const { token } = createAdminToken('admin', { ttlHours: 2, nowMs });
    const result = verifyAdminToken(token, { nowMs: nowMs + 60_000 });

    assert.equal(result.valid, true);
    assert.equal(result.payload.username, 'admin');
    assert.equal(result.payload.role, 'admin');
  });

  it('rejects tampered or malformed tokens', () => {
    const { token } = createAdminToken('admin');
    const [payloadPart, sigPart] = token.split('.');
    const tamperedSig = `${sigPart.slice(0, -1)}${sigPart.endsWith('a') ? 'b' : 'a'}`;

    assert.equal(verifyAdminToken(`${payloadPart}.${tamperedSig}`).valid, false);
    assert.equal(verifyAdminToken('not-a-valid-token').valid, false);
    assert.equal(verifyAdminToken('').valid, false);
  });

  it('rejects expired tokens', () => {
    const nowMs = 1_700_000_000_000;
    const { token } = createAdminToken('admin', { ttlHours: 1, nowMs });
    const expiredResult = verifyAdminToken(token, { nowMs: nowMs + 3600_000 + 1000 });

    assert.equal(expiredResult.valid, false);
    assert.equal(expiredResult.error, 'Token expired');
  });
});

describe('Admin API authentication integration tests', () => {
  let server;
  let baseUrl;
  const originalQueryRaw = prisma.$queryRaw;

  beforeEach(async () => {
    prisma.$queryRaw = async () => [{ '?column?': 1 }];
    process.env.ADMIN_USERNAME = 'admin';
    process.env.ADMIN_PASSWORD = 'test-password-123';
    process.env.ADMIN_TOKEN_SECRET = 'integration-test-secret';
    process.env.ADMIN_TOKEN_TTL_HOURS = '24';

    const app = createApiApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    prisma.$queryRaw = originalQueryRaw;
    restoreEnv();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('allows public GET /api/health without authentication', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
  });

  it('handles POST /api/auth/login validation, failure, and success', async () => {
    // Missing fields -> 400
    const missingRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin' }),
    });
    assert.equal(missingRes.status, 400);

    // Wrong password -> 401
    const badRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    });
    assert.equal(badRes.status, 401);

    // Valid credentials -> 200 with token
    const okRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'test-password-123' }),
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.success, true);
    assert.ok(okBody.token);
    assert.equal(okBody.user.username, 'admin');

    // GET /api/auth/me with token -> 200
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${okBody.token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.user.username, 'admin');
  });

  it('returns 503 on login when ADMIN_PASSWORD is not configured', async () => {
    process.env.ADMIN_PASSWORD = '';
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'any' }),
    });
    assert.equal(res.status, 503);
  });

  it('blocks protected admin endpoints without a valid token and allows with valid token', async () => {
    const protectedEndpoints = [
      { method: 'GET', path: '/api/stats' },
      { method: 'GET', path: '/api/users' },
      { method: 'GET', path: '/api/thumbnails' },
      { method: 'GET', path: '/api/broadcast/logs' },
      { method: 'GET', path: '/api/payment/list' },
      { method: 'GET', path: '/api/auth/me' },
      { method: 'POST', path: '/api/broadcast/send', body: {} },
      { method: 'POST', path: '/api/thumbnails', body: {} },
      { method: 'POST', path: '/api/payment/check', body: {} },
      { method: 'POST', path: '/api/payment/channel/migrate', body: {} },
    ];

    // Without token -> all return 401
    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : {},
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${ep.method} ${ep.path} without token`);
    }

    // Obtain valid token
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'test-password-123' }),
    });
    const { token } = await loginRes.json();

    // With valid token -> POST validation endpoints pass auth and reach route validation (400)
    const validatedPosts = [
      '/api/broadcast/send',
      '/api/thumbnails',
      '/api/payment/check',
      '/api/payment/channel/migrate',
    ];
    for (const path of validatedPosts) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 400, `Expected 400 (past auth) for POST ${path} with valid token`);
    }
  });

  it('keeps POST /api/payment/webhook public (not Admin-auth protected) but fail-closed without a secret', async () => {
    const previousSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    delete process.env.PAYMENT_WEBHOOK_SECRET;

    try {
      const res = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      // Not blocked by Admin Bearer auth (401). Webhook is disabled until a secret is configured.
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.success, false);
    } finally {
      if (previousSecret === undefined) {
        delete process.env.PAYMENT_WEBHOOK_SECRET;
      } else {
        process.env.PAYMENT_WEBHOOK_SECRET = previousSecret;
      }
    }
  });
});
