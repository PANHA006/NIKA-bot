import { logger } from './logger.js';

/**
 * ឧបករណ៍ជំនួយសម្រាប់ហៅ Telegram API ដោយដោះស្រាយ Rate Limit (HTTP 429)
 * Telegram ផ្ញើ error_code 429 ជាមួយ parameters.retry_after (វិនាទី)។
 */

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * ទាញយកចំនួនវិនាទីដែលត្រូវរង់ចាំ បើ error ជា 429
 * @returns {number|null} null ប្រសិនបើមិនមែន 429
 */
export const getRetryAfterSeconds = (error) => {
  const code = error?.response?.error_code ?? error?.code ?? error?.statusCode ?? error?.status;
  if (Number(code) !== 429) return null;

  const raw =
    error?.response?.parameters?.retry_after ??
    error?.parameters?.retry_after ??
    error?.retry_after;

  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return seconds;
  return 1;
};

/**
 * ហៅ Function ម្ដងទៀតប្រសិនបើជួប 429 (រហូតដល់ maxAttempts)
 * @param {() => Promise<any>} fn
 * @param {object} [options]
 * @param {number} [options.maxAttempts=3]
 * @param {number} [options.maxWaitMs=30000]
 * @param {(ms:number)=>Promise<void>} [options.sleepImpl]
 */
export const withTelegramRetry = async (
  fn,
  { maxAttempts = 3, maxWaitMs = 30000, sleepImpl = sleep } = {}
) => {
  let attempt = 0;

  for (;;) {
    try {
      return await fn();
    } catch (error) {
      const retryAfter = getRetryAfterSeconds(error);
      attempt += 1;

      if (retryAfter === null || attempt >= maxAttempts) {
        throw error;
      }

      const waitMs = Math.min(retryAfter * 1000, maxWaitMs);
      logger.warn({ waitSeconds: Math.round(waitMs / 1000), attempt, maxAttempts: maxAttempts - 1 }, '⏳ Telegram 429 — រង់ចាំ រួចព្យាយាមម្ដងទៀត');
      await sleepImpl(waitMs);
    }
  }
};
