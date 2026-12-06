import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import { getEffectivePricingForUser } from '../src/services/promotionService.js';
import { BASE_PRICES } from '../src/config/pricing.js';

describe('Promotions & Base Pricing ($4 Monthly / $15 Lifetime)', () => {
  let server;
  let baseUrl;
  let token;
  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalPromotion = prisma.promotion;
  const originalPayment = prisma.payment;

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'promo-test-secret';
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
    prisma.promotion = originalPromotion;
    prisma.payment = originalPayment;
    if (originalSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
    else process.env.ADMIN_TOKEN_SECRET = originalSecret;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('uses base prices $4 Monthly and $15 Lifetime when no promotion is active', async () => {
    const pricing = await getEffectivePricingForUser('12345', {
      db: {
        payment: { count: async () => 0 },
        promotion: { findMany: async () => [] },
      },
    });
    assert.equal(BASE_PRICES.MONTHLY, 4);
    assert.equal(BASE_PRICES.LIFETIME, 15);
    assert.equal(pricing.monthly.effectivePrice, 4);
    assert.equal(pricing.monthly.hasDiscount, false);
    assert.equal(pricing.lifetime.effectivePrice, 15);
    assert.equal(pricing.lifetime.hasDiscount, false);
  });

  it('applies FIRST_TIME_ONLY ($1) for new users and ALL_USERS ($2 / $7) for returning users', async () => {
    const promos = [
      { id: 1, name: 'First Month $1', audience: 'FIRST_TIME_ONLY', monthlyPrice: 1, lifetimePrice: null },
      { id: 2, name: '2-Month Launch', audience: 'ALL_USERS', monthlyPrice: 2, lifetimePrice: 7 },
    ];

    const firstTime = await getEffectivePricingForUser('100', {
      db: {
        payment: { count: async () => 0 },
        promotion: { findMany: async () => promos },
      },
    });
    assert.equal(firstTime.isFirstTimeBuyer, true);
    assert.equal(firstTime.monthly.effectivePrice, 1);
    assert.equal(firstTime.monthly.promotion.id, 1);
    assert.equal(firstTime.lifetime.effectivePrice, 7);
    assert.equal(firstTime.lifetime.promotion.id, 2);

    const returning = await getEffectivePricingForUser('100', {
      db: {
        payment: { count: async () => 1 },
        promotion: { findMany: async () => promos },
      },
    });
    assert.equal(returning.isFirstTimeBuyer, false);
    assert.equal(returning.monthly.effectivePrice, 2);
    assert.equal(returning.monthly.promotion.id, 2);
    assert.equal(returning.lifetime.effectivePrice, 7);
  });

  it('GET/POST/PUT/DELETE /api/promotions work and validate inputs', async () => {
    prisma.promotion = {
      findMany: async () => [
        {
          id: 1,
          name: 'Launch',
          audience: 'ALL_USERS',
          monthlyPrice: 2,
          lifetimePrice: 7,
          isActive: true,
          _count: { payments: 3 },
        },
      ],
      create: async ({ data }) => ({ id: 2, ...data }),
      findUnique: async ({ where }) => (where.id === 2 ? { id: 2, monthlyPrice: 2, lifetimePrice: 7 } : null),
      update: async ({ where, data }) => ({ id: where.id, monthlyPrice: 2, lifetimePrice: 7, ...data }),
      delete: async ({ where }) => ({ id: where.id }),
    };

    const listRes = await fetch(`${baseUrl}/api/promotions`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.basePrices.MONTHLY, 4);
    assert.equal(listBody.data[0].usageCount, 3);

    const badRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Invalid', audience: 'ALL_USERS' }),
    });
    assert.equal(badRes.status, 400);

    const createRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'First Month', audience: 'FIRST_TIME_ONLY', monthlyPrice: 1 }),
    });
    assert.equal(createRes.status, 201);

    const toggleRes = await fetch(`${baseUrl}/api/promotions/2`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(toggleRes.status, 200);

    const delRes = await fetch(`${baseUrl}/api/promotions/2`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delRes.status, 200);
  });
});
