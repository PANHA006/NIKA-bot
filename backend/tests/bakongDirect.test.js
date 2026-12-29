import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  checkGatewayPaymentStatus,
  computeBakongBackoffMs,
  createPaymentInvoice,
  pollPendingBakongPayments,
  resolvePaymentProvider,
} from '../src/services/paymentService.js';
import { bakongTokenPool, isJwtExpired } from '../src/services/bakongTokenPool.js';
import { createVerifyPaymentHandler } from '../src/handlers/commands/payment.js';

describe('Bakong Direct KHQR & Open API Verification', () => {
  const originalPayment = prisma.payment;
  const originalSubscription = prisma.subscription;
  const originalTransaction = prisma.$transaction;
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
    BAKONG_API_TOKEN: process.env.BAKONG_API_TOKEN,
    BAKONG_API_TOKENS: process.env.BAKONG_API_TOKENS,
    BAKONG_API_URL: process.env.BAKONG_API_URL,
    GATEWAY_ACCOUNT_ID: process.env.GATEWAY_ACCOUNT_ID,
    GATEWAY_MERCHANT_NAME: process.env.GATEWAY_MERCHANT_NAME,
    PAYMENT_QR_COOLDOWN_MS: process.env.PAYMENT_QR_COOLDOWN_MS,
    BAKONG_VERIFY_COOLDOWN_MS: process.env.BAKONG_VERIFY_COOLDOWN_MS,
    BAKONG_FALLBACK_GATEWAY: process.env.BAKONG_FALLBACK_GATEWAY,
  };

  beforeEach(() => {
    bakongTokenPool.reset();
    process.env.PAYMENT_PROVIDER = 'bakong_direct';
    process.env.BAKONG_API_TOKEN = 'test-bakong-token';
    delete process.env.BAKONG_API_TOKENS;
    process.env.BAKONG_API_URL = 'https://api-bakong.nbc.gov.kh';
    process.env.GATEWAY_ACCOUNT_ID = 'nika_test@bkrt';
    process.env.GATEWAY_MERCHANT_NAME = 'NIKA VIP';
    process.env.PAYMENT_QR_COOLDOWN_MS = '0';
    process.env.BAKONG_VERIFY_COOLDOWN_MS = '5000';
    delete process.env.BAKONG_FALLBACK_GATEWAY;
  });

  afterEach(() => {
    bakongTokenPool.reset();
    prisma.payment = originalPayment;
    prisma.subscription = originalSubscription;
    prisma.$transaction = originalTransaction;
    globalThis.fetch = originalFetch;

    for (const [k, v] of Object.entries(originalEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('resolves provider correctly from PAYMENT_PROVIDER and BAKONG_API_TOKEN', () => {
    assert.equal(resolvePaymentProvider(), 'bakong_direct');

    process.env.PAYMENT_PROVIDER = 'gateway';
    assert.equal(resolvePaymentProvider(), 'gateway');

    delete process.env.PAYMENT_PROVIDER;
    assert.equal(resolvePaymentProvider(), 'bakong_direct');

    delete process.env.BAKONG_API_TOKEN;
    assert.equal(resolvePaymentProvider(), 'gateway');
  });

  it('generates KHQR string, PNG data URL, and MD5 locally without calling fetch', async () => {
    let fetchCalled = false;
    globalThis.fetch = async () => {
      fetchCalled = true;
      throw new Error('Should not call fetch in bakong_direct mode');
    };

    let savedData = null;
    prisma.payment = {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 101, ...data }),
      update: async ({ data }) => {
        savedData = data;
        return { id: 101, ...data };
      },
    };

    const result = await createPaymentInvoice({
      userId: 55,
      planType: 'MONTHLY',
      amount: 1.0,
    });

    assert.equal(fetchCalled, false);
    assert.equal(result.success, true);
    assert.ok(result.qrString && result.qrString.length > 20);
    assert.ok(result.qrString.includes('5303840'), 'QR must encode USD currency 840');
    assert.ok(result.qrString.includes('NIKA VIP'), 'QR must encode merchant name');
    assert.ok(result.qrImage && result.qrImage.startsWith('data:image/png;base64,'));
    assert.match(result.md5, /^[a-f0-9]{32}$/i);
    assert.equal(savedData.transactionRef, result.md5);
  });

  it('verifies payment via Bakong Open API check_transaction_by_md5', async () => {
    let capturedUrl = null;
    let capturedAuth = null;
    let capturedBody = null;

    globalThis.fetch = async (url, opts) => {
      capturedUrl = String(url);
      capturedAuth = opts?.headers?.Authorization;
      capturedBody = JSON.parse(opts?.body || '{}');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          responseCode: 0,
          responseMessage: 'Success',
          data: { amount: 1.0, currency: 'USD', hash: 'abc' },
        }),
      };
    };

    prisma.payment = {
      findUnique: async () => ({
        id: 10,
        orderId: 'INV-BAKONG-1',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const status = await checkGatewayPaymentStatus('INV-BAKONG-1');

    assert.equal(capturedUrl, 'https://api-bakong.nbc.gov.kh/v1/check_transaction_by_md5');
    assert.equal(capturedAuth, 'Bearer test-bakong-token');
    assert.deepEqual(capturedBody, { md5: 'ea25c4cac4f145a4c1301c59c7ec3651' });
    assert.equal(status.paid, true);
    assert.equal(status.status, 'SUCCESS');
  });

  it('rejects Bakong verification when paid amount mismatches expected amount', async () => {
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        responseCode: 0,
        data: { amount: 0.5, currency: 'USD' },
      }),
    });

    prisma.payment = {
      findUnique: async () => ({
        id: 11,
        orderId: 'INV-BAKONG-MISMATCH',
        amount: '5.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const status = await checkGatewayPaymentStatus('INV-BAKONG-MISMATCH');
    assert.equal(status.paid, false);
    assert.equal(status.status, 'PENDING');
  });

  it('polls pending Bakong payments and fulfills paid orders', async () => {
    const fulfilled = [];
    const pendingRow = {
      id: 12,
      orderId: 'INV-POLL-1',
      userId: 7,
      planType: 'MONTHLY',
      amount: '1.00',
      currency: 'USD',
      status: 'PENDING',
      transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
      user: { id: 7, telegramId: '777888', name: 'Nika' },
    };

    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        responseCode: 0,
        data: { amount: 1.0, currency: 'USD' },
      }),
    });

    prisma.payment = {
      findMany: async () => [pendingRow],
      findUnique: async () => pendingRow,
      updateMany: async () => ({ count: 1 }),
      update: async ({ data }) => ({ ...pendingRow, ...data }),
    };

    prisma.subscription = {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 99, ...data }),
    };

    prisma.$transaction = async (fn) =>
      fn({
        payment: prisma.payment,
        subscription: prisma.subscription,
      });

    const res = await pollPendingBakongPayments({
      fulfillOrder: async (payload) => {
        fulfilled.push(payload);
      },
    });

    assert.equal(res.checkedCount, 1);
    assert.equal(res.activatedCount, 1);
    assert.equal(fulfilled.length, 1);
    assert.equal(fulfilled[0].payment.orderId, 'INV-POLL-1');
  });

  it('skips duplicate Bakong verify calls within cooldown window to save quota', async () => {
    let fetchCount = 0;
    globalThis.fetch = async () => {
      fetchCount += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ responseCode: 1, responseMessage: 'Pending' }),
      };
    };

    prisma.payment = {
      findUnique: async () => ({
        id: 13,
        orderId: 'INV-COOLDOWN-1',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    await checkGatewayPaymentStatus('INV-COOLDOWN-1');
    await checkGatewayPaymentStatus('INV-COOLDOWN-1');

    assert.equal(fetchCount, 1);
  });

  it('rotates multiple BAKONG_API_TOKENS round-robin and fails over on 429/401', async () => {
    delete process.env.BAKONG_API_TOKEN;
    process.env.BAKONG_API_TOKENS = 'token-one-111111, token-two-222222, token-three-333333';
    process.env.BAKONG_VERIFY_COOLDOWN_MS = '0';

    const usedAuths = [];
    globalThis.fetch = async (_url, opts) => {
      const auth = opts?.headers?.Authorization;
      usedAuths.push(auth);
      if (auth === 'Bearer token-one-111111') {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      if (auth === 'Bearer token-two-222222') {
        return { ok: false, status: 401, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          responseCode: 0,
          data: { amount: 1.0, currency: 'USD' },
        }),
      };
    };

    prisma.payment = {
      findUnique: async () => ({
        id: 14,
        orderId: 'INV-MULTI-1',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const status = await checkGatewayPaymentStatus('INV-MULTI-1');

    assert.equal(status.paid, true);
    assert.deepEqual(usedAuths, [
      'Bearer token-one-111111',
      'Bearer token-two-222222',
      'Bearer token-three-333333',
    ]);
    assert.deepEqual(bakongTokenPool.getAvailableTokens(), ['token-three-333333']);
  });

  it('detects expired JWT tokens and skips them in the pool', () => {
    const expiredPayload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 60 })).toString('base64url');
    const validPayload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    const expiredJwt = `header.${expiredPayload}.sig`;
    const validJwt = `header.${validPayload}.sig`;

    assert.equal(isJwtExpired(expiredJwt), true);
    assert.equal(isJwtExpired(validJwt), false);

    delete process.env.BAKONG_API_TOKEN;
    process.env.BAKONG_API_TOKENS = `${expiredJwt},${validJwt}`;
    assert.deepEqual(bakongTokenPool.getAvailableTokens(), [validJwt]);
  });

  it('returns quotaExhausted=true when all Bakong tokens hit 429 and prompts user to contact Admin', async () => {
    delete process.env.BAKONG_API_TOKEN;
    process.env.BAKONG_API_TOKENS = 'tok-exhausted-111111';
    process.env.BAKONG_VERIFY_COOLDOWN_MS = '0';

    globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });

    prisma.payment = {
      findUnique: async () => ({
        id: 15,
        orderId: 'INV-QUOTA-1',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const status = await checkGatewayPaymentStatus('INV-QUOTA-1');
    assert.equal(status.paid, false);
    assert.equal(status.quotaExhausted, true);

    const replies = [];
    const handler = createVerifyPaymentHandler({
      checkStatus: async () => status,
    });

    await handler({
      callbackQuery: { data: 'verify_pay:INV-QUOTA-1' },
      answerCbQuery: async () => {},
      reply: async (text, extra) => replies.push({ text, extra }),
    });

    assert.equal(replies.length, 1);
    assert.match(replies[0].text, /អស់កូតាប្រចាំថ្ងៃ/);
    const buttons = replies[0].extra.reply_markup.inline_keyboard.flat();
    assert.equal(buttons[0].callback_data, 'btn_pay_admin');
  });

  it('returns serviceUnavailable=true on Bakong 503 and prompts user to contact Admin', async () => {
    process.env.BAKONG_VERIFY_COOLDOWN_MS = '0';
    globalThis.fetch = async () => ({
      ok: false,
      status: 503,
      headers: new Headers({ server: 'Vercel', 'x-vercel-id': 'sin1::test' }),
      text: async () => JSON.stringify({ responseCode: 1, responseMessage: 'Service is currently unavailable' }),
    });

    prisma.payment = {
      findUnique: async () => ({
        id: 16,
        orderId: 'INV-503-1',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const status = await checkGatewayPaymentStatus('INV-503-1');
    assert.equal(status.paid, false);
    assert.equal(status.serviceUnavailable, true);

    const replies = [];
    const handler = createVerifyPaymentHandler({
      checkStatus: async () => status,
    });

    await handler({
      callbackQuery: { data: 'verify_pay:INV-503-1' },
      answerCbQuery: async () => {},
      reply: async (text, extra) => replies.push({ text, extra }),
    });

    assert.equal(replies.length, 1);
    assert.match(replies[0].text, /ការតភ្ជាប់ទៅកាន់ប្រព័ន្ធផ្ទៀងផ្ទាត់កំពុងមានបញ្ហាបណ្ដោះអាសន្ន/);
    const buttons = replies[0].extra.reply_markup.inline_keyboard.flat();
    assert.equal(buttons[0].callback_data, 'verify_pay:INV-503-1');
    assert.equal(buttons[1].callback_data, 'btn_pay_admin');
  });

  it('falls back to external gateway when Bakong returns 503 and BAKONG_FALLBACK_GATEWAY=true', async () => {
    process.env.BAKONG_VERIFY_COOLDOWN_MS = '0';
    process.env.BAKONG_FALLBACK_GATEWAY = 'true';

    const calledUrls = [];
    globalThis.fetch = async (url) => {
      const urlStr = String(url);
      calledUrls.push(urlStr);
      if (urlStr.includes('/v1/check_transaction_by_md5')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ responseCode: 0 }),
      };
    };

    prisma.payment = {
      findUnique: async () => ({
        id: 17,
        orderId: 'INV-FALLBACK-1',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const status = await checkGatewayPaymentStatus('INV-FALLBACK-1');
    assert.equal(status.paid, true);
    assert.equal(status.serviceUnavailable, undefined);
    assert.equal(calledUrls.length, 2);
    assert.ok(calledUrls[1].includes('/api/v1/check/ea25c4cac4f145a4c1301c59c7ec3651'));
  });

  it('computes exponential backoff with jitter and respects Retry-After on 503', async () => {
    const d1 = computeBakongBackoffMs(1, null, 5000);
    const d2 = computeBakongBackoffMs(2, null, 5000);
    const d3 = computeBakongBackoffMs(3, null, 5000);
    const dRetryAfter = computeBakongBackoffMs(1, '45', 5000);

    assert.ok(d1 >= 5000 && d1 < 7000);
    assert.ok(d2 >= 10000 && d2 < 12000);
    assert.ok(d3 >= 20000 && d3 < 22000);
    assert.equal(dRetryAfter, 45000);

    process.env.BAKONG_VERIFY_COOLDOWN_MS = '5000';
    let fetchCount = 0;
    globalThis.fetch = async () => {
      fetchCount += 1;
      return {
        ok: false,
        status: 503,
        headers: new Headers({ 'retry-after': '30', 'x-cache': 'Error from cloudfront' }),
        text: async () => '{"responseCode":1,"errorCode":20}',
      };
    };

    prisma.payment = {
      findUnique: async () => ({
        id: 18,
        orderId: 'INV-BACKOFF-1',
        amount: '1.00',
        currency: 'USD',
        status: 'PENDING',
        transactionRef: 'ea25c4cac4f145a4c1301c59c7ec3651',
        user: { id: 1, telegramId: '12345' },
      }),
    };

    const first = await checkGatewayPaymentStatus('INV-BACKOFF-1');
    const second = await checkGatewayPaymentStatus('INV-BACKOFF-1');

    assert.equal(fetchCount, 1);
    assert.equal(first.serviceUnavailable, true);
    assert.equal(second.serviceUnavailable, true);
    assert.ok(second.retryAfterSec >= 25);
  });
});
