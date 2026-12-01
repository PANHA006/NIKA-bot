import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getRetryAfterSeconds,
  withTelegramRetry,
} from '../src/utils/telegramRetry.js';

/**
 * F7 — Telegram 429 handling
 */
describe('F7 — Telegram retry helper', () => {
  const rateLimitError = (retryAfter) => {
    const error = new Error('429: Too Many Requests: retry after ' + retryAfter);
    error.response = { error_code: 429, parameters: { retry_after: retryAfter } };
    return error;
  };

  it('detects retry_after from a Telegraf 429 error', () => {
    assert.equal(getRetryAfterSeconds(rateLimitError(7)), 7);
    assert.equal(getRetryAfterSeconds(new Error('boom')), null);
    assert.equal(getRetryAfterSeconds({ code: 400 }), null);
  });

  it('waits for retry_after and then succeeds', async () => {
    const waits = [];
    let attempts = 0;

    const result = await withTelegramRetry(
      async () => {
        attempts += 1;
        if (attempts === 1) throw rateLimitError(3);
        return 'sent';
      },
      { sleepImpl: async (ms) => waits.push(ms) }
    );

    assert.equal(result, 'sent');
    assert.equal(attempts, 2);
    assert.deepEqual(waits, [3000]);
  });

  it('gives up after maxAttempts and rethrows the 429', async () => {
    let attempts = 0;

    await assert.rejects(
      () =>
        withTelegramRetry(
          async () => {
            attempts += 1;
            throw rateLimitError(1);
          },
          { maxAttempts: 3, sleepImpl: async () => {} }
        ),
      /Too Many Requests/
    );

    assert.equal(attempts, 3);
  });

  it('does not retry non-429 errors', async () => {
    let attempts = 0;
    let slept = false;

    await assert.rejects(
      () =>
        withTelegramRetry(
          async () => {
            attempts += 1;
            throw new Error('Forbidden: bot was blocked by the user');
          },
          { sleepImpl: async () => { slept = true; } }
        ),
      /bot was blocked/
    );

    assert.equal(attempts, 1);
    assert.equal(slept, false);
  });

  it('caps the wait at maxWaitMs', async () => {
    const waits = [];
    let attempts = 0;

    await withTelegramRetry(
      async () => {
        attempts += 1;
        if (attempts === 1) throw rateLimitError(120);
        return 'ok';
      },
      { maxWaitMs: 5000, sleepImpl: async (ms) => waits.push(ms) }
    );

    assert.deepEqual(waits, [5000]);
  });
});
