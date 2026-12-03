import crypto from 'node:crypto';

/**
 * HMAC-SHA256 លើ raw request body។
 * ត្រូវគណនាលើ byte ដើមរបស់ body (មិនមែនលើ JSON ដែល parse រួច) ដើម្បីកុំឱ្យទម្រង់ប្តូរ។
 */
export const computeWebhookSignature = (rawBody, secret) =>
  crypto
    .createHmac('sha256', secret)
    .update(String(rawBody ?? ''), 'utf8')
    .digest('hex');

/**
 * ផ្ទៀងផ្ទាត់ signature បែប timing-safe។
 * ទទួលទាំងទម្រង់ `sha256=<hex>` និង `<hex>` ដោយផ្ទាល់។
 */
export const verifyWebhookSignature = (rawBody, providedSignature, secret) => {
  if (!rawBody || !providedSignature || !secret) return false;

  const provided = String(providedSignature).trim().toLowerCase().replace(/^sha256=/, '');
  const expected = computeWebhookSignature(rawBody, secret);

  const providedBuf = Buffer.from(provided, 'hex');
  const expectedBuf = Buffer.from(expected, 'hex');

  if (providedBuf.length === 0 || providedBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
};
