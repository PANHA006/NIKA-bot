import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createPaymentInvoice } from '../src/services/paymentService.js';
import { createSelectPlanHandler } from '../src/handlers/commands/payment.js';

/**
 * F3 — គ្មាន Fallback QR ក្លែងក្លាយ
 * បើ Payment Gateway មិនផ្ដល់ KHQR ពិត ប្រព័ន្ធត្រូវបដិសេធ និងកត់ត្រា FAILED
 * មិនត្រូវបង្កើត QR ពី api.qrserver.com ដែលស្កេនមិនអាចទូទាត់បានឡើយ។
 */
describe('F3 — No fake fallback QR when the gateway is unavailable', () => {
  const originalPayment = prisma.payment;
  const originalFetch = globalThis.fetch;
  const originalProvider = process.env.PAYMENT_PROVIDER;

  beforeEach(() => {
    process.env.PAYMENT_PROVIDER = 'gateway';
    prisma.payment = {
      create: async ({ data }) => ({ id: 42, ...data }),
      update: async ({ data }) => ({ id: 42, ...data }),
    };
  });

  afterEach(() => {
    prisma.payment = originalPayment;
    globalThis.fetch = originalFetch;
    if (originalProvider === undefined) delete process.env.PAYMENT_PROVIDER;
    else process.env.PAYMENT_PROVIDER = originalProvider;
  });

  it('returns PAYMENT_GATEWAY_UNAVAILABLE and marks the payment FAILED on network error', async () => {
    let updatedData = null;
    prisma.payment.update = async ({ data }) => {
      updatedData = data;
      return { id: 42, ...data };
    };
    globalThis.fetch = async () => {
      throw new Error('ECONNREFUSED');
    };

    const result = await createPaymentInvoice({ userId: 7, planType: 'MONTHLY', amount: 1 });

    assert.equal(result.success, false);
    assert.equal(result.errorCode, 'PAYMENT_GATEWAY_UNAVAILABLE');
    assert.equal(result.qrImage, undefined);
    assert.deepEqual(updatedData, { status: 'FAILED' });
  });

  it('returns PAYMENT_GATEWAY_UNAVAILABLE when the gateway responds with an error status', async () => {
    let updatedData = null;
    let capturedHeaders = null;
    prisma.payment.update = async ({ data }) => {
      updatedData = data;
      return { id: 42, ...data };
    };
    globalThis.fetch = async (_url, opts) => {
      capturedHeaders = opts?.headers;
      return { ok: false, status: 403, text: async () => 'Forbidden by WAF' };
    };

    const result = await createPaymentInvoice({ userId: 7, planType: 'LIFETIME', amount: 5 });

    assert.equal(result.success, false);
    assert.equal(result.errorCode, 'PAYMENT_GATEWAY_UNAVAILABLE');
    assert.deepEqual(updatedData, { status: 'FAILED' });
    assert.ok(capturedHeaders?.['User-Agent']);
  });

  it('never calls api.qrserver.com as a fallback', async () => {
    const requestedUrls = [];
    globalThis.fetch = async (url) => {
      requestedUrls.push(String(url));
      throw new Error('network down');
    };

    await createPaymentInvoice({ userId: 7, planType: 'MONTHLY', amount: 1 });

    assert.equal(requestedUrls.length, 1);
    assert.ok(requestedUrls.every((u) => !u.includes('qrserver.com')));
  });

  it('shows a friendly retry message instead of a QR card when the gateway is down', async () => {
    const calls = { reply: [], replyWithPhoto: [], savedState: [] };

    const handler = createSelectPlanHandler({
      getOrCreateUser: async () => ({ user: { id: 7 } }),
      checkSubscription: async () => ({ hasAccess: false }),
      createInvoice: async () => ({
        success: false,
        errorCode: 'PAYMENT_GATEWAY_UNAVAILABLE',
        error: 'gateway down',
      }),
      generateCardBuffer: () => Buffer.from('never-used'),
      saveUserState: async (payload) => {
        calls.savedState.push(payload);
        return null;
      },
    });

    const ctx = {
      from: { id: 999111, first_name: 'Nika' },
      callbackQuery: { id: 'cb', data: 'pay_plan:MONTHLY' },
      answerCbQuery: async () => {},
      sendChatAction: async () => {},
      reply: async (text, extra) => {
        calls.reply.push({ text, extra });
      },
      replyWithPhoto: async (photo, extra) => {
        calls.replyWithPhoto.push({ photo, extra });
      },
    };

    await handler(ctx);

    assert.equal(calls.replyWithPhoto.length, 0);
    assert.equal(calls.reply.length, 1);
    assert.match(calls.reply[0].text, /បញ្ហាបច្ចេកទេស/);

    const buttons = calls.reply[0].extra.reply_markup.inline_keyboard.flat();
    assert.equal(buttons[0].callback_data, 'pay_plan:MONTHLY');
    assert.equal(buttons[1].callback_data, 'btn_pay_admin');

    // មិនត្រូវរក្សា Pending Order ព្រោះគ្មានវិក្កយបត្រពិត
    assert.equal(calls.savedState.length, 0);
  });
});
