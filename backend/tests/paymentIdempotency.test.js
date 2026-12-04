import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import { activateSubscription } from '../src/services/paymentService.js';
import { createApiApp } from '../src/api/server.js';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * F2 — Idempotent subscription activation
 * ធានាថាការហៅ activateSubscription ស្ទួន (Webhook ស្ទួន ឬ Webhook + Manual Check)
 * មិនបន្ថែមសុពលភាព +30 ថ្ងៃច្រើនដងឡើយ។
 */
describe('F2 — Idempotent subscription activation', () => {
  const originalPayment = prisma.payment;
  const originalSubscription = prisma.subscription;
  const originalUser = prisma.user;
  const originalCreateInvite = bot.telegram.createChatInviteLink;
  const originalSendMessage = bot.telegram.sendMessage;

  const createStatefulMocks = ({ initialStatus = 'PENDING' } = {}) => {
    const state = { status: initialStatus, transactionRef: 'MD5-IDEMP' };
    const calls = { create: 0, update: 0, inviteLinkUpdates: 0 };

    prisma.payment = {
      findUnique: async () => ({
        id: 1,
        orderId: 'INV-IDEMP',
        amount: 1,
        planType: 'MONTHLY',
        status: state.status,
        userId: 7,
        transactionRef: state.transactionRef,
      }),
      updateMany: async ({ where }) => {
        if (where?.id !== undefined) {
          if (state.status !== 'PENDING') return { count: 0 };
          state.status = 'SUCCESS';
          return { count: 1 };
        }
        calls.inviteLinkUpdates += 1;
        return { count: 1 };
      },
    };

    prisma.subscription = {
      findFirst: async () => null,
      create: async ({ data }) => {
        calls.create += 1;
        return { id: 1, ...data };
      },
      update: async ({ data }) => {
        calls.update += 1;
        return { id: 1, ...data };
      },
    };

    return { state, calls };
  };

  afterEach(() => {
    prisma.payment = originalPayment;
    prisma.subscription = originalSubscription;
    prisma.user = originalUser;
    bot.telegram.createChatInviteLink = originalCreateInvite;
    bot.telegram.sendMessage = originalSendMessage;
  });

  it('creates exactly one subscription with +30 days on first activation', async () => {
    const { calls } = createStatefulMocks();

    const before = Date.now();
    const result = await activateSubscription('INV-IDEMP', 'MD5-IDEMP');
    const after = Date.now();

    assert.equal(result.success, true);
    assert.equal(result.alreadyProcessed, false);
    assert.equal(calls.create, 1);
    assert.equal(calls.update, 0);

    const expireMs = new Date(result.subscription.expireDate).getTime();
    assert.ok(expireMs >= before + THIRTY_DAYS_MS - 1000);
    assert.ok(expireMs <= after + THIRTY_DAYS_MS + 1000);
  });

  it('does not extend the subscription again when called a second time', async () => {
    const { calls } = createStatefulMocks();

    const first = await activateSubscription('INV-IDEMP', 'MD5-IDEMP');
    const second = await activateSubscription('INV-IDEMP', 'MD5-IDEMP');
    const third = await activateSubscription('INV-IDEMP', 'MD5-IDEMP');

    assert.equal(first.success, true);
    assert.equal(first.alreadyProcessed, false);
    assert.equal(second.success, true);
    assert.equal(second.alreadyProcessed, true);
    assert.equal(third.alreadyProcessed, true);

    // សំខាន់បំផុត៖ គ្មានការបង្កើត ឬបន្ថែម Subscription ស្ទួន
    assert.equal(calls.create, 1);
    assert.equal(calls.update, 0);
    assert.equal(second.subscription, null);
  });

  it('refuses to activate a payment that is already FAILED', async () => {
    createStatefulMocks({ initialStatus: 'FAILED' });

    const result = await activateSubscription('INV-IDEMP', 'MD5-IDEMP');

    assert.equal(result.success, false);
    assert.match(result.error, /មិនអាច Activate បានទេ/);
  });

  it('a duplicated webhook delivery sends the invite link only once', async () => {
    const previousSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-idemp';

    const { calls } = createStatefulMocks();
    let inviteCalls = 0;
    let sentMessages = 0;

    prisma.user = { findUnique: async () => ({ id: 7, telegramId: '7218162967', name: 'Nika' }) };
    bot.telegram.createChatInviteLink = async () => {
      inviteCalls += 1;
      return { invite_link: 'https://t.me/+idem' };
    };
    bot.telegram.sendMessage = async () => {
      sentMessages += 1;
      return { message_id: 1 };
    };

    const app = createApiApp();
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const payload = { order_id: 'INV-IDEMP', status: 'PAID', amount: 1, transaction_ref: 'MD5-IDEMP' };
    const headers = { 'Content-Type': 'application/json', 'x-webhook-secret': 'whsec-idemp' };

    try {
      const first = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const second = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      assert.equal(first.status, 200);
      assert.equal(second.status, 200);

      const secondBody = await second.json();
      assert.match(secondBody.message, /already processed/i);

      assert.equal(inviteCalls, 1);
      assert.ok(sentMessages >= 2, 'should send invite and user receipt once');
      assert.equal(calls.create, 1);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      if (previousSecret === undefined) {
        delete process.env.PAYMENT_WEBHOOK_SECRET;
      } else {
        process.env.PAYMENT_WEBHOOK_SECRET = previousSecret;
      }
    }
  });
});
