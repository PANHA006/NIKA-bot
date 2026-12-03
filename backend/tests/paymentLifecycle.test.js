import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import {
  cancelPendingPaymentOrder,
  cleanupExpiredPayments,
  createPaymentInvoice,
  sendPaymentFailedNotification,
} from '../src/services/paymentService.js';

describe('Payment lifecycle: Pending->Failed (15m), Failed cleanup (24h), and Bot notification', () => {
  const originalPayment = prisma.payment;
  const originalUserState = prisma.userState;
  const originalSendMessage = bot.telegram.sendMessage;

  beforeEach(() => {
    prisma.userState = {
      updateMany: async () => ({ count: 1 }),
    };
  });

  afterEach(() => {
    prisma.payment = originalPayment;
    prisma.userState = originalUserState;
    bot.telegram.sendMessage = originalSendMessage;
  });

  it('sendPaymentFailedNotification sends Telegram message with retry and admin buttons', async () => {
    const sent = [];
    bot.telegram.sendMessage = async (chatId, text, extra) => {
      sent.push({ chatId, text, extra });
    };

    await sendPaymentFailedNotification('123456', {
      orderId: 'INV-1001',
      planType: 'MONTHLY',
    });

    assert.equal(sent.length, 1);
    assert.equal(sent[0].chatId, '123456');
    assert.match(sent[0].text, /INV-1001/);
    assert.match(sent[0].text, /FAILED/);
    assert.equal(sent[0].extra.parse_mode, 'HTML');
    assert.equal(sent[0].extra.reply_markup.inline_keyboard[0][0].callback_data, 'btn_view_plans');
    assert.equal(sent[0].extra.reply_markup.inline_keyboard[1][0].callback_data, 'btn_pay_admin');
  });

  it('sendPaymentFailedNotification catches Telegram errors safely', async () => {
    bot.telegram.sendMessage = async () => {
      throw new Error('Forbidden: bot was blocked by the user');
    };

    await assert.doesNotReject(() =>
      sendPaymentFailedNotification('999', { orderId: 'INV-BLOCKED', planType: 'LIFETIME' })
    );
  });

  it('cleanupExpiredPayments marks >15m PENDING as FAILED, notifies users, and deletes FAILED older than the retention window', async () => {
    const nowMs = 1_700_000_000_000;
    let updatedArgs = null;
    let deletedArgs = null;
    let stateUpdatedArgs = null;
    const notified = [];

    prisma.payment = {
      findMany: async () => [
        {
          id: 11,
          orderId: 'INV-OLD-1',
          planType: 'LIFETIME',
          user: { id: 2, telegramId: '7218162967' },
        },
      ],
      updateMany: async (args) => {
        updatedArgs = args;
        return { count: 1 };
      },
      deleteMany: async (args) => {
        deletedArgs = args;
        return { count: 3 };
      },
    };
    prisma.userState = {
      updateMany: async (args) => {
        stateUpdatedArgs = args;
        return { count: 1 };
      },
    };

    const result = await cleanupExpiredPayments({
      nowMs,
      pendingTimeoutMinutes: 15,
      notifyUser: async (telegramId, payment) => {
        notified.push({ telegramId, orderId: payment.orderId });
      },
    });

    assert.deepEqual(result, { expiredCount: 1, deletedCount: 3 });
    assert.deepEqual(updatedArgs.where.id, { in: [11] });
    assert.deepEqual(updatedArgs.data, { status: 'FAILED' });
    assert.deepEqual(stateUpdatedArgs.where.pendingOrderId, { in: ['INV-OLD-1'] });
    assert.equal(notified.length, 1);
    assert.equal(notified[0].telegramId, '7218162967');
    const expectedCutoff = new Date(nowMs - 90 * 24 * 60 * 60 * 1000);
    assert.equal(deletedArgs.where.status, 'FAILED');
    assert.equal(deletedArgs.where.createdAt.lt.getTime(), expectedCutoff.getTime());

    // F18 — FAILED payment ដែលបង្កើតថ្ងៃនេះ ត្រូវរក្សាទុក (មិនលុបទេ)
    assert.ok(
      deletedArgs.where.createdAt.lt.getTime() < nowMs - 24 * 60 * 60 * 1000,
      'retention cutoff must keep at least a full day of audit history'
    );
  });

  it('F18 — honours PAYMENT_FAILED_RETENTION_DAYS and never deletes recent FAILED payments', async () => {
    const nowMs = 1_700_000_000_000;
    const originalRetention = process.env.PAYMENT_FAILED_RETENTION_DAYS;
    process.env.PAYMENT_FAILED_RETENTION_DAYS = '30';

    let deletedArgs = null;
    prisma.payment = {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
      deleteMany: async (args) => {
        deletedArgs = args;
        return { count: 0 };
      },
    };

    try {
      await cleanupExpiredPayments({ nowMs, pendingTimeoutMinutes: 15 });
    } finally {
      if (originalRetention === undefined) delete process.env.PAYMENT_FAILED_RETENTION_DAYS;
      else process.env.PAYMENT_FAILED_RETENTION_DAYS = originalRetention;
    }

    assert.equal(
      deletedArgs.where.createdAt.lt.getTime(),
      new Date(nowMs - 30 * 24 * 60 * 60 * 1000).getTime()
    );
  });

  it('reuses existing active PENDING QR for the same plan and enforces cooldown', async () => {
    const origCooldown = process.env.PAYMENT_QR_COOLDOWN_MS;
    process.env.PAYMENT_QR_COOLDOWN_MS = '0';

    let createdCount = 0;
    prisma.payment = {
      findFirst: async () => ({
        orderId: 'INV-REUSE-1',
        userId: 501,
        amount: 1,
        planType: 'MONTHLY',
        qrString: '000201010212...',
        qrImage: 'BASE64_IMAGE',
        transactionRef: 'MD5-REUSE',
      }),
      create: async () => {
        createdCount += 1;
        return {};
      },
    };

    try {
      const reused = await createPaymentInvoice({ userId: 501, planType: 'MONTHLY', amount: 1 });
      assert.equal(reused.success, true);
      assert.equal(reused.reused, true);
      assert.equal(reused.orderId, 'INV-REUSE-1');
      assert.equal(createdCount, 0);

      process.env.PAYMENT_QR_COOLDOWN_MS = '30000';
      const limited = await createPaymentInvoice({ userId: 501, planType: 'MONTHLY', amount: 1 });
      assert.equal(limited.success, false);
      assert.equal(limited.errorCode, 'QR_RATE_LIMITED');
      assert.ok(limited.retryAfterSec >= 1);
    } finally {
      if (origCooldown === undefined) delete process.env.PAYMENT_QR_COOLDOWN_MS;
      else process.env.PAYMENT_QR_COOLDOWN_MS = origCooldown;
    }
  });

  it('cancels a PENDING order directly via cancelPendingPaymentOrder', async () => {
    let updateWhere = null;
    prisma.payment = {
      updateMany: async ({ where }) => {
        updateWhere = where;
        return { count: 1 };
      },
    };

    const res = await cancelPendingPaymentOrder({ userId: 501, orderId: 'INV-CANCEL-1' });
    assert.equal(res.cancelled, true);
    assert.equal(updateWhere.orderId, 'INV-CANCEL-1');
    assert.equal(updateWhere.status, 'PENDING');
  });
});
