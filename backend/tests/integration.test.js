import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';

/**
 * F26 — End-to-end integration tests against a real Express app.
 *
 * Unlike the unit-style suites that stub individual Prisma models, these
 * tests exercise the full middleware stack: helmet, request IDs, the auth
 * middleware, JSON body parsing, pagination metadata and the error handler.
 * Prisma is stubbed only at the boundary so no database is required.
 */
describe('F26 — API integration', () => {
  let server;
  let baseUrl;
  let adminToken;

  const VALID_USERNAME = 'admin';
  const VALID_PASSWORD = 'integration-test-password';

  const originalEnv = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_TOKEN_SECRET: process.env.ADMIN_TOKEN_SECRET,
    PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET,
  };

  const json = (res) => res.json();

  const authed = (path, options = {}) =>
    fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
        ...(options.headers || {}),
      },
    });

  const originalPrismaModels = {
    payment: prisma.payment,
    user: prisma.user,
    broadcastLog: prisma.broadcastLog,
  };

  before(async () => {
    prisma.payment = {
      findUnique: async () => null,
    };
    prisma.user = {
      findMany: async () => [],
      count: async () => 0,
    };
    prisma.broadcastLog = {
      findMany: async () => [],
      count: async () => 0,
      aggregate: async () => ({ _sum: { sentCount: 0, failedCount: 0 } }),
    };

    process.env.ADMIN_USERNAME = VALID_USERNAME;
    process.env.ADMIN_PASSWORD = VALID_PASSWORD;
    process.env.ADMIN_TOKEN_SECRET = 'integration-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = 'integration-webhook-secret';

    const app = createApiApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    // Obtain a token through the real login endpoint
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: VALID_USERNAME, password: VALID_PASSWORD }),
    });
    assert.equal(loginRes.status, 200, 'login should succeed');
    const loginBody = await json(loginRes);
    adminToken = loginBody.token || loginBody.data?.token;
    assert.ok(adminToken, 'login must return a token');
  });

  after(async () => {
    prisma.payment = originalPrismaModels.payment;
    prisma.user = originalPrismaModels.user;
    prisma.broadcastLog = originalPrismaModels.broadcastLog;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  // ---------- Authentication ----------

  describe('authentication', () => {
    it('rejects a wrong password with 401', async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: VALID_USERNAME, password: 'wrong' }),
      });
      assert.equal(res.status, 401);
    });

    it('blocks every protected route without a token', async () => {
      const routes = ['/api/users', '/api/stats', '/api/channels', '/api/thumbnails', '/api/payment/list'];
      for (const route of routes) {
        const res = await fetch(`${baseUrl}${route}`);
        assert.equal(res.status, 401, `${route} must require auth`);
      }
    });

    it('rejects a forged token', async () => {
      const res = await fetch(`${baseUrl}/api/users`, {
        headers: { Authorization: 'Bearer not-a-real-token' },
      });
      assert.equal(res.status, 401);
    });
  });

  // ---------- Payment webhook ----------

  describe('payment webhook', () => {
    it('fails closed when the secret header is missing', async () => {
      const res = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: 'INV-1', status: 'PAID' }),
      });
      assert.equal(res.status, 401);
    });

    it('rejects a wrong secret', async () => {
      const res = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-webhook-secret': 'nope' },
        body: JSON.stringify({ order_id: 'INV-1', status: 'PAID' }),
      });
      assert.equal(res.status, 401);
    });

    it('rejects a valid secret with a missing order_id', async () => {
      const res = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-secret': 'integration-webhook-secret',
        },
        body: JSON.stringify({ status: 'PAID' }),
      });
      assert.equal(res.status, 400);
    });

    it('returns 404 for an unknown order id when authenticated', async () => {
      const res = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-secret': 'integration-webhook-secret',
        },
        body: JSON.stringify({ order_id: 'INV-DOES-NOT-EXIST', status: 'PAID' }),
      });
      assert.equal(res.status, 404);
    });
  });

  // ---------- Users CRUD ----------

  describe('users CRUD', () => {
    it('lists users with pagination metadata', async () => {
      const res = await authed('/api/users?page=1&limit=10');
      assert.equal(res.status, 200);

      const body = await json(res);
      assert.equal(body.success, true);
      assert.ok(Array.isArray(body.data));
      assert.ok(body.pagination);
      for (const key of ['page', 'limit', 'total', 'totalPages']) {
        assert.ok(key in body.pagination, `pagination.${key} missing`);
      }
    });

    it('validates required fields when creating a user', async () => {
      const res = await authed('/api/users', {
        method: 'POST',
        body: JSON.stringify({ name: 'No Telegram Id' }),
      });
      assert.equal(res.status, 400);
    });

    it('returns 400 for a malformed user id', async () => {
      const res = await authed('/api/users/not-a-number');
      assert.equal(res.status, 400);
    });

    it('serves unknown API routes as JSON 404', async () => {
      const res = await authed('/api/users/1/unknown-sub-route');
      const body = await json(res);
      assert.ok([404, 405].includes(res.status));
      assert.equal(body.success, false);
    });
  });

  // ---------- Broadcast ----------

  describe('broadcast', () => {
    it('rejects a broadcast without a message', async () => {
      const res = await authed('/api/broadcast/send', {
        method: 'POST',
        body: JSON.stringify({ title: 'Missing body' }),
      });
      assert.equal(res.status, 400);

      const body = await json(res);
      assert.equal(body.success, false);
    });

    it('exposes broadcast history with summary counts', async () => {
      const res = await authed('/api/broadcast/logs');
      assert.equal(res.status, 200);

      const body = await json(res);
      assert.equal(body.success, true);
      assert.ok(Array.isArray(body.data));
      assert.ok(body.summary);
      for (const key of ['totalCampaigns', 'totalSent', 'totalFailed', 'campaignsToday']) {
        assert.ok(key in body.summary, `summary.${key} missing`);
      }
    });
  });

  // ---------- Health ----------

  describe('health', () => {
    it('is public and reports dependency status', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.ok([200, 503].includes(res.status));

      const body = await json(res);
      assert.ok(['ok', 'degraded'].includes(body.status));
      assert.ok(body.checks.database);
    });
  });
});
