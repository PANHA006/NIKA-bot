import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import { expireSubscriptions, removeUserFromVipChats } from '../src/services/paymentService.js';

/**
 * F5 — Subscription expiry
 * MONTHLY ដែលផុតកំណត់ត្រូវកត់ត្រាជា EXPIRED ដោយ Cron
 * ហើយស្ថិតិ/Filter VIP ត្រូវគិតតែ subscription ដែលនៅមានសុពលភាពប៉ុណ្ណោះ។
 */
describe('F5 — Subscription expiry handling', () => {
  let server;
  let baseUrl;
  let token;

  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalSubscription = prisma.subscription;
  const originalUser = prisma.user;
  const originalPayment = prisma.payment;
  const originalVideo = prisma.videoThumbnail;

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'expiry-test-secret';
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
    prisma.subscription = originalSubscription;
    prisma.user = originalUser;
    prisma.payment = originalPayment;
    prisma.videoThumbnail = originalVideo;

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

  it('expireSubscriptions marks only expired MONTHLY rows as EXPIRED', async () => {
    let captured = null;
    prisma.subscription = {
      updateMany: async (args) => {
        captured = args;
        return { count: 4 };
      },
    };

    const now = new Date('2026-12-01T00:00:00.000Z');
    const result = await expireSubscriptions({ now });

    assert.deepEqual(result, { expiredCount: 4 });
    assert.equal(captured.where.status, 'ACTIVE');
    assert.equal(captured.where.planType, 'MONTHLY');
    assert.equal(captured.where.expireDate.lt.getTime(), now.getTime());
    assert.deepEqual(captured.data, { status: 'EXPIRED' });
  });

  it('expireSubscriptions swallows database errors and reports zero', async () => {
    prisma.subscription = {
      updateMany: async () => {
        throw new Error('connection lost');
      },
    };

    const result = await expireSubscriptions();
    assert.deepEqual(result, { expiredCount: 0 });
  });

  it('GET /api/stats counts only still-valid VIP subscriptions', async () => {
    let capturedWhere = null;

    prisma.user = { count: async () => 10 };
    prisma.videoThumbnail = { count: async () => 0 };
    prisma.payment = { aggregate: async () => ({ _sum: { amount: null }, _count: 0 }) };
    prisma.subscription = {
      count: async (args) => {
        capturedWhere = args.where;
        return 3;
      },
    };

    const res = await fetch(`${baseUrl}/api/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.vipSubscribers, 3);
    assert.equal(capturedWhere.status, 'ACTIVE');
    assert.equal(capturedWhere.OR[0].planType, 'LIFETIME');
    assert.ok(capturedWhere.OR[1].expireDate.gt instanceof Date);
  });

  it('GET /api/users?filter=VIP excludes expired MONTHLY subscriptions', async () => {
    let capturedWhere = null;

    prisma.user = {
      findMany: async (args) => {
        capturedWhere = args.where;
        return [];
      },
      count: async () => 0,
    };

    const res = await fetch(`${baseUrl}/api/users?filter=VIP`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);

    const some = capturedWhere.subscriptions.some;
    assert.equal(some.status, 'ACTIVE');
    assert.equal(some.OR[0].planType, 'LIFETIME');
    assert.ok(some.OR[1].expireDate.gt instanceof Date);
  });

  it('GET /api/users filters expired rows in include.subscriptions and prioritizes LIFETIME', async () => {
    let capturedIncludeWhere = null;

    prisma.user = {
      findMany: async (args) => {
        capturedIncludeWhere = args.include.subscriptions.where;
        return [
          {
            id: 1,
            telegramId: '100',
            name: 'Multi Sub User',
            subscriptions: [
              { planType: 'TRIAL', expireDate: new Date('2026-12-05T00:00:00.000Z') },
              { planType: 'LIFETIME', expireDate: null },
            ],
          },
        ];
      },
      count: async () => 1,
    };

    const res = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);

    assert.equal(capturedIncludeWhere.status, 'ACTIVE');
    assert.equal(capturedIncludeWhere.OR[0].planType, 'LIFETIME');
    assert.ok(capturedIncludeWhere.OR[1].expireDate.gt instanceof Date);

    const body = await res.json();
    assert.equal(body.data[0].vipPlan, 'LIFETIME');
    assert.equal(body.data[0].vipExpireDate, null);
  });

  it('removeUserFromVipChats retries on Telegram 429 rate limits', async () => {
    const originalChannel = prisma.channel;
    prisma.channel = {
      findMany: async () => [{ channelId: '-1001234', discussionChatId: null }],
    };

    let banAttempts = 0;
    let unbanAttempts = 0;
    const fakeTelegram = {
      banChatMember: async () => {
        banAttempts += 1;
        if (banAttempts === 1) {
          throw { response: { error_code: 429, parameters: { retry_after: 0 } } };
        }
      },
      unbanChatMember: async () => {
        unbanAttempts += 1;
      },
    };

    try {
      const result = await removeUserFromVipChats('999', { telegram: fakeTelegram });
      assert.deepEqual(result, { removedChats: 1 });
      assert.equal(banAttempts, 2);
      assert.equal(unbanAttempts, 1);
    } finally {
      prisma.channel = originalChannel;
    }
  });
});
