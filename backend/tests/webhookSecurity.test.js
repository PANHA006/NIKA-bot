import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import { createApiApp } from '../src/api/server.js';

/**
 * F1 — Webhook Security
 * ធានាថា Webhook ត្រូវបានការពារដោយ Secret ជាចាំបាច់ (fail-closed)
 * និងផ្ទៀងផ្ទាត់ចំនួនទឹកប្រាក់មុនពេល Activate សមាជិកភាព។
 */
describe('F1 — Payment webhook security', () => {
  let server;
  let baseUrl;

  const originalSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  const originalPayment = prisma.payment;
  const originalSubscription = prisma.subscription;
  const originalUser = prisma.user;
  const originalCreateInvite = bot.telegram.createChatInviteLink;
  const originalSendMessage = bot.telegram.sendMessage;

  const postWebhook = (body, headers = {}) =>
    fetch(`${baseUrl}/api/payment/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  beforeEach(async () => {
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
    prisma.subscription = originalSubscription;
    prisma.user = originalUser;
    bot.telegram.createChatInviteLink = originalCreateInvite;
    bot.telegram.sendMessage = originalSendMessage;

    if (originalSecret === undefined) {
      delete process.env.PAYMENT_WEBHOOK_SECRET;
    } else {
      process.env.PAYMENT_WEBHOOK_SECRET = originalSecret;
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('rejects every webhook with 503 when PAYMENT_WEBHOOK_SECRET is not configured', async () => {
    delete process.env.PAYMENT_WEBHOOK_SECRET;

    const res = await postWebhook({ order_id: 'INV-1', status: 'PAID' }, { 'x-webhook-secret': 'anything' });
    assert.equal(res.status, 503);

    const body = await res.json();
    assert.equal(body.success, false);
    assert.match(body.error, /not configured/i);
  });

  it('rejects requests without a secret header when the secret is configured', async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-test';

    const res = await postWebhook({ order_id: 'INV-1', status: 'PAID' });
    assert.equal(res.status, 401);
  });

  it('rejects requests with a wrong secret header', async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-test';

    const res = await postWebhook({ order_id: 'INV-1', status: 'PAID' }, { 'x-webhook-secret': 'wrong' });
    assert.equal(res.status, 401);
  });

  it('accepts a valid secret and then validates the payload', async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-test';

    const res = await postWebhook({}, { 'x-webhook-secret': 'whsec-test' });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /order_id/i);
  });

  it('returns 404 for an unknown order_id', async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-test';
    prisma.payment = { findUnique: async () => null };

    const res = await postWebhook(
      { order_id: 'INV-UNKNOWN', status: 'PAID' },
      { 'x-webhook-secret': 'whsec-test' }
    );
    assert.equal(res.status, 404);
  });

  it('rejects an amount mismatch before activating the subscription', async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-test';
    let activated = false;

    prisma.payment = {
      findUnique: async () => ({ id: 1, orderId: 'INV-AMT', amount: 5, planType: 'LIFETIME', userId: 7 }),
      update: async () => {
        activated = true;
        return {};
      },
      updateMany: async () => ({ count: 0 }),
    };

    const res = await postWebhook(
      { order_id: 'INV-AMT', status: 'PAID', amount: 1 },
      { 'x-webhook-secret': 'whsec-test' }
    );

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /amount mismatch/i);
    assert.equal(activated, false);
  });

  it('activates and sends an invite when secret and amount are valid', async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-test';

    const payment = {
      id: 1,
      orderId: 'INV-OK',
      amount: 1,
      planType: 'MONTHLY',
      status: 'PENDING',
      userId: 7,
      transactionRef: 'MD5-ABC',
    };
    const inviteCalls = [];
    const sentMessages = [];

    prisma.payment = {
      findUnique: async () => payment,
      update: async ({ data }) => ({ ...payment, ...data }),
      updateMany: async () => ({ count: 1 }),
    };
    prisma.subscription = {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 3, ...data }),
    };
    prisma.user = {
      findUnique: async () => ({ id: 7, telegramId: '7218162967', name: 'Nika' }),
    };
    bot.telegram.createChatInviteLink = async (channelId, options) => {
      inviteCalls.push({ channelId, options });
      return { invite_link: 'https://t.me/+onetimelink' };
    };
    bot.telegram.sendMessage = async (chatId, text) => {
      sentMessages.push({ chatId, text });
      return { message_id: 1 };
    };

    const res = await postWebhook(
      { order_id: 'INV-OK', status: 'PAID', amount: 1, transaction_ref: 'MD5-ABC' },
      { 'x-webhook-secret': 'whsec-test' }
    );

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(inviteCalls.length, 1);
    assert.equal(inviteCalls[0].options.creates_join_request, true);
    assert.equal(inviteCalls[0].options.member_limit, undefined);
    const userMessages = sentMessages.filter((m) => m.chatId === '7218162967');
    assert.equal(userMessages.length, 1);
    assert.match(userMessages[0].text, /Official Receipt/i);
    assert.match(userMessages[0].text, /អបអរសាទរ/);
    assert.ok(sentMessages.some((m) => m.chatId === '-1005971383525'));
  });
});
