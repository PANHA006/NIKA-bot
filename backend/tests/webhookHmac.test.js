import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiApp } from '../src/api/server.js';
import { prisma } from '../src/database/prisma.js';
import {
  computeWebhookSignature,
  verifyWebhookSignature,
} from '../src/utils/webhookSignature.js';

/**
 * F1+ — HMAC signature លើ webhook body។
 * ស្រេចចិត្ត៖ បើកំណត់ PAYMENT_WEBHOOK_HMAC_SECRET នោះ request ត្រូវមាន signature ត្រឹមត្រូវ។
 */
describe('Payment webhook HMAC signature', () => {
  const HMAC_SECRET = 'hmac-test-secret-0123456789';
  const WEBHOOK_SECRET = 'header-secret';

  const originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  const originalHmacSecret = process.env.PAYMENT_WEBHOOK_HMAC_SECRET;
  const originalPayment = prisma.payment;

  let server;
  let baseUrl;

  const start = async () => {
    const app = createApiApp({ rateLimit: false, httpLogging: false });
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  };

  const postRaw = (rawBody, headers = {}) =>
    fetch(`${baseUrl}/api/payment/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: rawBody,
    });

  beforeEach(async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.PAYMENT_WEBHOOK_HMAC_SECRET = HMAC_SECRET;
    // order មិនស្គាល់ → 404 បញ្ជាក់ថា request បានឆ្លងកាត់ការផ្ទៀងផ្ទាត់ហើយ
    prisma.payment = { findUnique: async () => null };
    await start();
  });

  afterEach(async () => {
    prisma.payment = originalPayment;

    if (originalWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = originalWebhookSecret;

    if (originalHmacSecret === undefined) delete process.env.PAYMENT_WEBHOOK_HMAC_SECRET;
    else process.env.PAYMENT_WEBHOOK_HMAC_SECRET = originalHmacSecret;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('computes and verifies a sha256 signature', () => {
    const body = '{"order_id":"INV-1","status":"PAID"}';
    const signature = computeWebhookSignature(body, HMAC_SECRET);

    assert.match(signature, /^[a-f0-9]{64}$/);
    assert.equal(verifyWebhookSignature(body, signature, HMAC_SECRET), true);
    assert.equal(verifyWebhookSignature(body, `sha256=${signature}`, HMAC_SECRET), true);
    assert.equal(verifyWebhookSignature(body, signature, 'other-secret'), false);
    assert.equal(verifyWebhookSignature(`${body} `, signature, HMAC_SECRET), false);
    assert.equal(verifyWebhookSignature(body, '', HMAC_SECRET), false);
    assert.equal(verifyWebhookSignature('', signature, HMAC_SECRET), false);
  });

  it('accepts a request with a valid signature', async () => {
    const body = JSON.stringify({ order_id: 'INV-UNKNOWN', status: 'PAID' });
    const res = await postRaw(body, {
      'x-webhook-secret': WEBHOOK_SECRET,
      'x-webhook-signature': computeWebhookSignature(body, HMAC_SECRET),
    });

    assert.equal(res.status, 404);
    const payload = await res.json();
    assert.match(payload.error, /Unknown order_id/);
  });

  it('rejects a request with an invalid signature', async () => {
    const body = JSON.stringify({ order_id: 'INV-UNKNOWN', status: 'PAID' });
    const res = await postRaw(body, {
      'x-webhook-secret': WEBHOOK_SECRET,
      'x-webhook-signature': 'deadbeef',
    });

    assert.equal(res.status, 401);
    const payload = await res.json();
    assert.match(payload.error, /signature/i);
  });

  it('rejects a request with a missing signature', async () => {
    const body = JSON.stringify({ order_id: 'INV-UNKNOWN', status: 'PAID' });
    const res = await postRaw(body, { 'x-webhook-secret': WEBHOOK_SECRET });

    assert.equal(res.status, 401);
  });

  it('skips signature checks when the HMAC secret is not configured', async () => {
    delete process.env.PAYMENT_WEBHOOK_HMAC_SECRET;

    const body = JSON.stringify({ order_id: 'INV-UNKNOWN', status: 'PAID' });
    const res = await postRaw(body, { 'x-webhook-secret': WEBHOOK_SECRET });

    assert.equal(res.status, 404);
  });
});
