import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';

/**
 * F11 — Rate limiting
 * /api/auth/login ត្រូវកំណត់ចំនួនការព្យាយាម ដើម្បីការពារ brute force។
 * នៅក្នុង test env limiter ត្រូវបិទដោយស្វ័យប្រវត្តិ (លើកលែងពេលបើកដោយច្បាស់លាស់)។
 */
describe('F11 — Login rate limiting', () => {
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalUsername = process.env.ADMIN_USERNAME;
  const originalTrustProxy = process.env.TRUST_PROXY;
  const originalQueryRaw = prisma.$queryRaw;
  let server;
  let baseUrl;

  const listen = async (app) => {
    const s = await new Promise((resolve) => {
      const instance = app.listen(0, () => resolve(instance));
    });
    return { s, url: `http://127.0.0.1:${s.address().port}` };
  };

  const login = (password = 'wrong-password') =>
    fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password }),
    });

  beforeEach(() => {
    prisma.$queryRaw = async () => [{ '?column?': 1 }];
    process.env.ADMIN_USERNAME = 'admin';
    process.env.ADMIN_PASSWORD = 'correct-horse-battery-staple';
  });

  afterEach(async () => {
    prisma.$queryRaw = originalQueryRaw;
    if (originalPassword === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = originalPassword;
    }
    if (originalUsername === undefined) {
      delete process.env.ADMIN_USERNAME;
    } else {
      process.env.ADMIN_USERNAME = originalUsername;
    }
    if (originalTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = originalTrustProxy;
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('blocks the 6th failed login attempt with HTTP 429', async () => {
    const { s, url } = await listen(createApiApp({ rateLimit: true }));
    server = s;
    baseUrl = url;

    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await login();
      statuses.push(res.status);
    }

    assert.deepEqual(statuses.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(statuses[5], 429);

    const blocked = await login();
    const body = await blocked.json();
    assert.equal(body.success, false);
    assert.match(body.error, /ច្រើនដងពេក/);
  });

  it('keeps the health endpoint reachable even when login is throttled', async () => {
    const { s, url } = await listen(createApiApp({ rateLimit: true }));
    server = s;
    baseUrl = url;

    for (let i = 0; i < 6; i += 1) {
      await login();
    }

    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const body = await health.json();
    assert.equal(body.status, 'ok');
  });

  it('does not throttle when the app is created without rate limiting (test default)', async () => {
    const { s, url } = await listen(createApiApp());
    server = s;
    baseUrl = url;

    const statuses = [];
    for (let i = 0; i < 8; i += 1) {
      const res = await login();
      statuses.push(res.status);
    }

    assert.equal(statuses.includes(429), false);
    assert.ok(statuses.every((code) => code === 401));
  });

  it('rate limits each client separately behind a reverse proxy when TRUST_PROXY is set', async () => {
    process.env.TRUST_PROXY = '1';
    const app = createApiApp({ rateLimit: true });
    assert.equal(app.get('trust proxy'), 1, 'numeric hop count should be applied');

    const { s, url } = await listen(app);
    server = s;
    baseUrl = url;

    const loginFrom = (ip) =>
      fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
        body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
      });

    const firstClient = [];
    for (let i = 0; i < 6; i += 1) {
      firstClient.push((await loginFrom('203.0.113.10')).status);
    }
    assert.deepEqual(firstClient.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(firstClient[5], 429);

    // Client ផ្សេងត្រូវមាន counter ដាច់គ្នា — មិនត្រូវរងផលពី client ទី១
    const otherClient = await loginFrom('198.51.100.20');
    assert.equal(otherClient.status, 401);
  });
});
