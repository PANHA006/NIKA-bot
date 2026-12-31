import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { prisma } from '../src/database/prisma.js';
import {
  computePaywayHash,
  formatPaywayReqTime,
  toPaywayTranId,
} from '../src/services/abaPaywayService.js';
import {
  checkGatewayPaymentStatus,
  createPaymentInvoice,
  resolvePaymentProvider,
} from '../src/services/paymentService.js';
import paymentRouter from '../src/api/routes/payment.js';

describe('ABA PayWay Integration', () => {
  const originalPayment = prisma.payment;
  const originalSubscription = prisma.subscription;
  const originalUser = prisma.user;
  const originalUserState = prisma.userState;
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
    ABA_PAYWAY_BASE_URL: process.env.ABA_PAYWAY_BASE_URL,
    ABA_PAYWAY_MERCHANT_ID: process.env.ABA_PAYWAY_MERCHANT_ID,
    ABA_PAYWAY_API_KEY: process.env.ABA_PAYWAY_API_KEY,
    ABA_PAYWAY_CALLBACK_URL: process.env.ABA_PAYWAY_CALLBACK_URL,
    PAYMENT_QR_COOLDOWN_MS: process.env.PAYMENT_QR_COOLDOWN_MS,
  };

  beforeEach(() => {
    process.env.PAYMENT_PROVIDER = 'aba_payway';
    process.env.ABA_PAYWAY_BASE_URL = 'https://checkout-sandbox.payway.com.kh';
    process.env.ABA_PAYWAY_MERCHANT_ID = 'ec460000';
    process.env.ABA_PAYWAY_API_KEY = 'aba-test-secret-key';
    process.env.ABA_PAYWAY_CALLBACK_URL = 'https://example.com/api/payment/aba-webhook';
    process.env.PAYMENT_QR_COOLDOWN_MS = '0';
  });

  afterEach(() => {
    prisma.payment = originalPayment;
    prisma.subscription = originalSubscription;
    prisma.user = originalUser;
    prisma.userState = originalUserState;
    globalThis.fetch = originalFetch;

    for (const [k, v] of Object.entries(originalEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('computes HMAC-SHA512 Base64 hash and formats req_time and tran_id <= 20 chars', () => {
    assert.equal(resolvePaymentProvider(), 'aba_payway');
    const dt = new Date(Date.UTC(2026, 11, 30, 5, 10, 9));
    assert.equal(formatPaywayReqTime(dt), '20261230051009');

    const tranId = toPaywayTranId('INV-1798530292493-6273');
    assert.ok(tranId.length <= 20);
    assert.equal(tranId, 'INV17985302924936273');

    const expected = crypto.createHmac('sha512', 'k1').update('abc').digest('base64');
    assert.equal(computePaywayHash('abc', 'k1'), expected);
  });

  it('creates invoice via ABA PayWay generate-qr and stores tranId in transactionRef', async () => {
    let capturedUrl = null;
    let capturedBody = null;
    globalThis.fetch = async (url, opts) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: { code: '00', message: 'Success' },
          qrString: '00020101021229180014aba_test@abaa520459995303840540115802KH5904NIKA6010Phnom Penh6304ABCD',
        }),
      };
    };

    let updatedData = null;
    prisma.payment = {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 50, ...data }),
      update: async ({ data }) => {
        updatedData = data;
        return { id: 50, ...data };
      },
    };

    const res = await createPaymentInvoice({ userId: 9, planType: 'MONTHLY', amount: 1.0 });

    assert.equal(res.success, true);
    assert.equal(capturedUrl, 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/generate-qr');
    assert.equal(capturedBody.merchant_id, 'ec460000');
    assert.equal(capturedBody.payment_option, 'abapay_khqr');
    assert.equal(capturedBody.amount, '1.00');
    assert.ok(res.qrImage.startsWith('data:image/png;base64,'));
    assert.equal(updatedData.transactionRef, capturedBody.tran_id);
  });

  it('verifies payment via ABA PayWay check-transaction-2 and rejects amount mismatch', async () => {
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: { code: '00' },
        data: { payment_status: 'APPROVED', total_amount: 1.0, payment_currency: 'USD', apv: '123456' },
      }),
    });

    prisma.payment = {
      findUnique: async () => ({
        id: 51,
        orderId: 'INV-1798530292493-1111',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'NV17985302924931111',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const okRes = await checkGatewayPaymentStatus('INV-1798530292493-1111');
    assert.equal(okRes.paid, true);
    assert.equal(okRes.status, 'SUCCESS');

    prisma.payment.findUnique = async () => ({
      id: 52,
      orderId: 'INV-1798530292493-2222',
      amount: '5.00',
      currency: 'USD',
      status: 'PENDING',
      transactionRef: 'NV17985302924932222',
      user: { id: 1, telegramId: '12345' },
    });

    const mismatchRes = await checkGatewayPaymentStatus('INV-1798530292493-2222');
    assert.equal(mismatchRes.paid, false);
  });

  it('handles POST /api/payment/aba-webhook with server-to-server double verification', async () => {
    const paymentRow = {
      id: 53,
      orderId: 'INV-1798530292493-3333',
      userId: 8,
      planType: 'MONTHLY',
      amount: '1.00',
      currency: 'USD',
      status: 'PENDING',
      transactionRef: 'NV17985302924933333',
      user: { id: 8, telegramId: '888999', name: 'AbaUser' },
    };

    globalThis.fetch = async (url, opts) => {
      if (String(url).startsWith('http://127.0.0.1:')) {
        return originalFetch(url, opts);
      }
      assert.ok(String(url).includes('/api/payment-gateway/v1/payments/check-transaction-2'));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: { code: '00' },
          data: { payment_status: 'APPROVED', total_amount: 1.0, payment_currency: 'USD', apv: '654321' },
        }),
      };
    };

    prisma.payment = {
      findFirst: async () => paymentRow,
      findUnique: async () => paymentRow,
      updateMany: async () => ({ count: 1 }),
      update: async ({ data }) => ({ ...paymentRow, ...data }),
    };
    prisma.subscription = {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 200, ...data }),
    };
    prisma.user = {
      findUnique: async () => paymentRow.user,
    };
    prisma.userState = {
      upsert: async () => ({}),
    };

    const app = express();
    app.use(express.json());
    app.use('/api/payment', paymentRouter);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/payment/aba-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tran_id: 'NV17985302924933333', status: '00', apv: '654321' }),
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
