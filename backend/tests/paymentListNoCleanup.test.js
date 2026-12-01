import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';

/**
 * F6 — Dashboard polling must not trigger payment cleanup
 * GET /api/payment/list ត្រូវបានហៅរៀងរាល់ 10s ដោយ Dashboard។
 * បើវាហៅ cleanupExpiredPayments() នោះនឹងមាន DB writes និងសារ Telegram ស្ទួនរាល់ 10 វិនាទី។
 */
describe('F6 — GET /api/payment/list does not run payment cleanup', () => {
  let server;
  let baseUrl;
  let token;

  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalPayment = prisma.payment;
  const originalUserState = prisma.userState;

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'no-cleanup-test-secret';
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
    prisma.userState = originalUserState;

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

  it('returns the payment list without any deleteMany / updateMany side effects', async () => {
    const calls = { findMany: 0, deleteMany: 0, updateMany: 0 };

    prisma.payment = {
      findMany: async () => {
        calls.findMany += 1;
        return [{ id: 1, orderId: 'ORD-1', amount: 1, status: 'SUCCESS' }];
      },
      count: async () => 1,
      aggregate: async () => ({ _sum: { amount: 1 } }),
      deleteMany: async () => {
        calls.deleteMany += 1;
        return { count: 0 };
      },
      updateMany: async () => {
        calls.updateMany += 1;
        return { count: 0 };
      },
    };

    const res = await fetch(`${baseUrl}/api/payment/list?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.length, 1);

    // គ្រាន់តែអានទិន្នន័យ — គ្មានការសម្អាត ឬកែប្រែអ្វីទេ
    assert.equal(calls.findMany, 1);
    assert.equal(calls.deleteMany, 0);
    assert.equal(calls.updateMany, 0);
  });
});
