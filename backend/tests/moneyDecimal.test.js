import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';

/**
 * F10 — Decimal money
 * Prisma ត្រឡប់ Decimal object ដែល JSON.stringify ចេញជា string។
 * API ត្រូវរក្សា contract ជា JSON number ដើម្បីកុំឱ្យ Dashboard គណនាខុស។
 */
describe('F10 — Money fields are returned as JSON numbers', () => {
  let server;
  let baseUrl;
  let token;

  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalPayment = prisma.payment;
  const originalUser = prisma.user;
  const originalVideo = prisma.videoThumbnail;
  const originalSubscription = prisma.subscription;

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'money-decimal-test-secret';
    token = createAdminToken('admin').token;

    const app = createApiApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    prisma.payment = originalPayment;
    prisma.user = originalUser;
    prisma.videoThumbnail = originalVideo;
    prisma.subscription = originalSubscription;

    if (originalSecret === undefined) {
      delete process.env.ADMIN_TOKEN_SECRET;
    } else {
      process.env.ADMIN_TOKEN_SECRET = originalSecret;
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('GET /api/stats converts a Decimal aggregate into a JSON number', async () => {
    prisma.user = { count: async () => 10 };
    prisma.videoThumbnail = { count: async () => 4 };
    prisma.subscription = { count: async () => 3 };
    prisma.payment = {
      aggregate: async () => ({
        _sum: { amount: new Prisma.Decimal('17.50') },
        _count: 5,
      }),
    };

    const res = await fetch(`${baseUrl}/api/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.totalRevenue, 17.5);
    assert.equal(typeof body.data.totalRevenue, 'number');
    assert.equal(body.data.totalPayments, 5);
  });

  it('GET /api/payment/list returns numeric amount per row and numeric totalRevenue', async () => {
    prisma.payment = {
      findMany: async () => [
        {
          id: 10,
          orderId: 'ORD-10',
          amount: new Prisma.Decimal('5.00'),
          status: 'SUCCESS',
          planType: 'LIFETIME',
        },
      ],
      count: async () => 1,
      aggregate: async () => ({ _sum: { amount: new Prisma.Decimal('5.00') } }),
    };

    const res = await fetch(`${baseUrl}/api/payment/list?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].amount, 5);
    assert.equal(typeof body.data[0].amount, 'number');
    assert.equal(body.summary.totalRevenue, 5);
    assert.equal(typeof body.summary.totalRevenue, 'number');
  });

  it('handles a null aggregate (no successful payments) without throwing', async () => {
    prisma.user = { count: async () => 0 };
    prisma.videoThumbnail = { count: async () => 0 };
    prisma.subscription = { count: async () => 0 };
    prisma.payment = {
      aggregate: async () => ({ _sum: { amount: null }, _count: 0 }),
    };

    const res = await fetch(`${baseUrl}/api/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.totalRevenue, 0);
    assert.equal(body.data.totalPayments, 0);
  });
});
