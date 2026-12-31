import { Markup } from 'telegraf';
import { BakongKHQR, khqrData, IndividualInfo } from 'bakong-khqr';
import QRCode from 'qrcode';
import { prisma } from '../database/prisma.js';
import { bot } from '../config/bot.js';
import { sendInviteLinkToUser } from './channelService.js';
import { findOrCreateUser } from './userService.js';
import { upsertUserState } from './userStateService.js';
import { USER_STATES } from '../domain/user/userStateMachine.js';
import { logger } from '../utils/logger.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { calculateSubscriptionOutcome } from '../domain/payment/subscriptionPolicy.js';
import { BASE_PRICES, formatUsdShort } from '../config/pricing.js';
import { getGatewaySettingsSync } from './supportSettingsService.js';
import { bakongTokenPool, maskBakongToken } from './bakongTokenPool.js';
import { checkAbaTransaction, generateAbaKhqr, toPaywayTranId } from './abaPaywayService.js';

const GATEWAY_BASE_URL = process.env.PAYMENT_GATEWAY_URL || 'https://lorndavid.online';
const DEFAULT_BAKONG_API_URL = 'https://api-bakong.nbc.gov.kh';

/**
 * កំណត់ Payment Provider:
 * - 'bakong_direct': បង្កើត KHQR ក្នុង Server ផ្ទាល់ (bakong-khqr) + ផ្ទៀងផ្ទាត់តាម Bakong Open API
 * - 'gateway': ហៅទៅ Payment Gateway ខាងក្រៅ (PAYMENT_GATEWAY_URL)
 */
export const resolvePaymentProvider = () => {
  const raw = String(process.env.PAYMENT_PROVIDER || '').trim().toLowerCase();
  if (raw === 'aba_payway' || raw === 'aba') return 'aba_payway';
  if (raw === 'bakong_direct' || raw === 'bakong') return 'bakong_direct';
  if (raw === 'gateway') return 'gateway';
  return bakongTokenPool.hasAnyConfiguredToken() ? 'bakong_direct' : 'gateway';
};

const qrCooldownByUser = new Map();
const getQrCooldownMs = () => {
  const raw = Number(process.env.PAYMENT_QR_COOLDOWN_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 30 * 1000;
};

const bakongVerifyStateByOrder = new Map();
const getBakongVerifyCooldownMs = () => {
  const raw = Number(process.env.BAKONG_VERIFY_COOLDOWN_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 5 * 1000;
};

export const computeBakongBackoffMs = (consecutiveErrors, retryAfterHeader, baseCooldownMs = 5000) => {
  if (!Number.isFinite(baseCooldownMs) || baseCooldownMs <= 0) return 0;
  const expMs = Math.min(60 * 1000, baseCooldownMs * 2 ** Math.max(0, consecutiveErrors - 1));
  const jitterMs = Math.floor(Math.random() * 2000);
  const retrySec = Number(retryAfterHeader);
  const retryAfterMs = Number.isFinite(retrySec) && retrySec > 0 ? Math.min(retrySec * 1000, 120 * 1000) : 0;
  return Math.max(expMs + jitterMs, retryAfterMs);
};

let lastQuotaExhaustedAlertAt = 0;
const notifyAdminQuotaExhausted = async (orderId) => {
  if (process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT)) return;
  const now = Date.now();
  if (now - lastQuotaExhaustedAlertAt < 60 * 60 * 1000) return;
  lastQuotaExhaustedAlertAt = now;

  const serviceChannelId = process.env.SERVICE_CHANNEL_ID;
  if (!serviceChannelId || typeof bot?.telegram?.sendMessage !== 'function') return;

  await bot.telegram
    .sendMessage(
      serviceChannelId,
      `⚠️ <b>Bakong API Quota Exhausted (100 req/day)</b>\n\n` +
        `• Token ទាំងអស់បានអស់កូតាប្រចាំថ្ងៃ (<code>429</code>)។\n` +
        `• វិក្កយបត្រចុងក្រោយ: <code>${orderId}</code>\n` +
        `• ដំណោះស្រាយ: បន្ថែម Token ថ្មីចូល <code>BAKONG_API_TOKENS</code> ឬជួយ Approve វិក្កយបត្រជូនអតិថិជន។`,
      { parse_mode: 'HTML' }
    )
    .catch(() => {});
};

/**
 * បោះបង់វិក្កយបត្រ PENDING របស់ User ដោយផ្ទាល់ (PENDING ➜ FAILED)
 */
export const cancelPendingPaymentOrder = async ({ userId, orderId }) => {
  if (!orderId) return { cancelled: false };
  const where = {
    orderId: String(orderId),
    status: 'PENDING',
    ...(userId ? { userId: Number(userId) } : {}),
  };
  const updated = await prisma.payment.updateMany({
    where,
    data: { status: 'FAILED' },
  });
  if (updated?.count > 0 && prisma.userState?.updateMany) {
    await prisma.userState
      .updateMany({
        where: { pendingOrderId: String(orderId) },
        data: { pendingOrderId: null, currentState: USER_STATES.IDLE, lastAction: 'PAYMENT_CANCELLED' },
      })
      .catch(() => {});
  }
  return { cancelled: (updated?.count ?? 0) > 0 };
};

/**
 * បង្កើតវិក្កយបត្របង់ប្រាក់ និងទាញយក KHQR ពី Gateway API (lorndavid.online)
 * Endpoint: POST /api/v1/khqr/generate
 * ការពារ Spam: User ១ នាក់មាន PENDING ច្រើនបំផុត ១, Reuse QR ដដែលបើ Plan ដូចគ្នា, និង Cooldown 30s
 * @param {object} params - { userId, planType, amount }
 * @returns {Promise<{ success: boolean, payment?: object, qrImage?: string, qrString?: string, deeplink?: string, md5?: string, reused?: boolean, errorCode?: string, retryAfterSec?: number, error?: string }>}
 */
export const createPaymentInvoice = async ({ userId, planType, amount, promotionId = null }) => {
  try {
    const cooldownMs = getQrCooldownMs();
    const userKey = userId ? String(userId) : null;
    if (userKey && cooldownMs > 0) {
      const lastAt = qrCooldownByUser.get(userKey) || 0;
      const elapsed = Date.now() - lastAt;
      if (elapsed < cooldownMs) {
        const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
        return {
          success: false,
          errorCode: 'QR_RATE_LIMITED',
          retryAfterSec,
          error: `សូមរង់ចាំ ${retryAfterSec} វិនាទី មុនពេលសុំ QR ថ្មីម្ដងទៀត។`,
        };
      }
    }

    // ពិនិត្យ PENDING ចុងក្រោយរបស់ User (ការពារកុំឱ្យ User ១ នាក់មាន PENDING ច្រើន)
    if (userId && typeof prisma.payment?.findFirst === 'function') {
      const configuredMin = Number(process.env.PAYMENT_PENDING_TIMEOUT_MINUTES);
      const timeoutMin = Number.isFinite(configuredMin) && configuredMin > 0 ? configuredMin : 15;
      const cutoff = new Date(Date.now() - timeoutMin * 60 * 1000);
      const existingPending = await prisma.payment
        .findFirst({
          where: {
            userId: Number(userId),
            status: 'PENDING',
            createdAt: { gt: cutoff },
          },
          orderBy: { createdAt: 'desc' },
        })
        .catch(() => null);

      if (existingPending) {
        const samePlanAndAmount =
          existingPending.planType === planType &&
          Number(existingPending.amount) === Number(amount);
        if (samePlanAndAmount && (existingPending.qrString || existingPending.qrImage)) {
          if (userKey) qrCooldownByUser.set(userKey, Date.now());
          const safeQrImage =
            existingPending.qrImage === 'BASE64_IMAGE' ? null : existingPending.qrImage;
          return {
            success: true,
            reused: true,
            payment: existingPending,
            orderId: existingPending.orderId,
            amount: Number(existingPending.amount ?? amount),
            planType: existingPending.planType,
            qrImage: safeQrImage,
            qrString: existingPending.qrString,
            md5: existingPending.transactionRef,
          };
        }

        // បើ User ប្ដូរ Plan ថ្មី → បិទ PENDING ចាស់ជាមុន
        await prisma.payment
          .updateMany({
            where: { userId: Number(userId), status: 'PENDING' },
            data: { status: 'FAILED' },
          })
          .catch(() => {});
      }
    }

    const timestamp = Date.now();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderId = `INV-${timestamp}-${randomSuffix}`;

    // ១. កត់ត្រាព័ត៌មានបង់ប្រាក់ដំបូងក្នុង Database (Status: PENDING)
    const payment = await prisma.payment.create({
      data: {
        orderId,
        userId,
        amount,
        currency: 'USD',
        planType,
        status: 'PENDING',
        ...(promotionId ? { promotionId: Number(promotionId) } : {}),
      },
    });

    let qrImage = null;
    let qrString = null;
    let md5 = null;
    let deeplink = null;

    // ២. បង្កើត KHQR ផ្ទាល់តាម bakong-khqr ឬហៅ Payment Gateway API
    const gateway = getGatewaySettingsSync();
    const provider = resolvePaymentProvider();

    if (provider === 'aba_payway') {
      try {
        const tranId = toPaywayTranId(orderId);
        const configuredMin = Number(process.env.PAYMENT_PENDING_TIMEOUT_MINUTES);
        const timeoutMin = Number.isFinite(configuredMin) && configuredMin > 0 ? configuredMin : 15;
        logger.info({ orderId, tranId, amount }, 'Creating KHQR via ABA PayWay');
        const abaRes = await generateAbaKhqr({
          tranId,
          amount,
          currency: 'USD',
          lifetimeMin: timeoutMin,
        });
        if (abaRes.success) {
          qrString = abaRes.qrString;
          qrImage = abaRes.qrImage;
          md5 = tranId;
          logger.info({ orderId, tranId }, 'ABA PayWay KHQR created');
        }
      } catch (abaErr) {
        logger.warn({ error: abaErr.message, orderId }, 'Error generating ABA PayWay KHQR:');
      }
    } else if (provider === 'bakong_direct') {
      try {
        logger.info({ orderId, amount, accountId: gateway.accountId }, 'Generating KHQR locally via bakong-khqr');
        const merchantCity = String(process.env.GATEWAY_MERCHANT_CITY || 'Phnom Penh').trim() || 'Phnom Penh';
        const configuredMin = Number(process.env.PAYMENT_PENDING_TIMEOUT_MINUTES);
        const timeoutMin = Number.isFinite(configuredMin) && configuredMin > 0 ? configuredMin : 15;
        const individualInfo = new IndividualInfo(
          gateway.accountId,
          gateway.merchantName || 'NIKA VIP',
          merchantCity,
          {
            currency: khqrData.currency.usd,
            amount: parseFloat(amount),
            billNumber: orderId,
            storeLabel: gateway.storeLabel,
            expirationTimestamp: Date.now() + timeoutMin * 60 * 1000,
          }
        );
        const khqr = new BakongKHQR();
        const khqrRes = khqr.generateIndividual(individualInfo);

        if (khqrRes?.status?.code === 0 && khqrRes?.data?.qr) {
          qrString = khqrRes.data.qr;
          md5 = khqrRes.data.md5;
          qrImage = await QRCode.toDataURL(qrString, { width: 380, margin: 1 });
          logger.info({ md5, orderId }, 'Local Bakong KHQR generated');
        } else {
          logger.warn({ status: khqrRes?.status, orderId }, 'bakong-khqr failed to generate QR');
        }
      } catch (khqrErr) {
        logger.warn({ error: khqrErr.message, orderId }, 'Error generating local Bakong KHQR:');
      }
    } else {
      try {
        logger.info({ orderId, amount }, 'Creating KHQR via gateway');
        const headers = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'NikaTelegramBot/1.0 (+https://t.me)',
        };
        if (process.env.PAYMENT_GATEWAY_API_KEY) {
          headers['X-API-Key'] = process.env.PAYMENT_GATEWAY_API_KEY;
          headers.Authorization = `Bearer ${process.env.PAYMENT_GATEWAY_API_KEY}`;
        }
        const response = await fetch(`${GATEWAY_BASE_URL}/api/v1/khqr/generate`, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            accountId: gateway.accountId,
            merchantName: gateway.merchantName,
            amount: parseFloat(amount),
            currency: 'USD',
            billNumber: orderId,
            storeLabel: gateway.storeLabel,
          }),
        });

        if (response.ok) {
          const data = await response.json();
          md5 = data.md5;
          qrImage = data.qrImage || data.qrDataUrl;
          qrString = data.qrString || data.qr;
          deeplink = data.deeplink;
          logger.info({ md5, hasDeeplink: Boolean(deeplink) }, 'Gateway KHQR created');
        } else {
          const responseBody =
            typeof response.text === 'function'
              ? (await response.text().catch(() => '')).slice(0, 300)
              : '';
          logger.warn(
            { response_status: response.status, response_body: responseBody || undefined },
            'Gateway API returned HTTP {response_status}'
          );
        }
      } catch (apiErr) {
        logger.warn({ apiErr_message: apiErr.message }, 'Could not reach gateway API directly:');
      }
    }

    // ❌ បើ Gateway មិនផ្ដល់ QR ពិត ➜ បដិសេធ (ហាមបង្កើត QR ក្លែងក្លាយដែលស្កេនមិនបាន)
    if (!qrImage) {
      await prisma.payment
        .update({
          where: { id: payment.id },
          data: { status: 'FAILED' },
        })
        .catch((err) => logger.warn({ error: err.message }, 'Could not mark payment as FAILED:'));

      logger.error({ orderId }, 'Gateway did not return KHQR for {orderId} — rejecting invoice');
      return {
        success: false,
        errorCode: 'PAYMENT_GATEWAY_UNAVAILABLE',
        error: 'មិនអាចបង្កើត KHQR បានទេ — Payment Gateway មិនឆ្លើយតប',
      };
    }

    // ធ្វើបច្ចុប្បន្នភាពទិន្នន័យ MD5 និង QR ក្នុង Database
    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        qrString,
        qrImage,
        transactionRef: md5 || `TXN-${orderId}`,
      },
    });

    if (userKey) {
      qrCooldownByUser.set(userKey, Date.now());
    }

    return {
      success: true,
      payment: updatedPayment,
      orderId,
      amount,
      planType,
      qrImage,
      qrString,
      md5,
      deeplink,
    };
  } catch (error) {
    logger.error({ err: error }, 'Error creating payment invoice:');
    return { success: false, error: error.message };
  }
};

const checkViaExternalGateway = async (md5) => {
  try {
    logger.info({ md5 }, 'Checking NBC ledger via gateway (/api/v1/check/{md5})...');
    const response = await fetch(`${GATEWAY_BASE_URL}/api/v1/check/${md5}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'NikaTelegramBot/1.0 (+https://t.me)',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.ok) {
      const status = await response.json();
      if (status.responseCode === 0) {
        logger.info({ md5 }, 'Payment verified on NBC ledger via gateway (MD5: {md5})');
        return true;
      }
      logger.info({ statusMessage: status.responseMessage || 'Pending transfer' }, 'Gateway payment status');
    } else {
      logger.warn({ response_status: response.status, md5 }, 'Gateway check API returned HTTP {response_status}');
    }
  } catch (err) {
    logger.warn({ error: err.message }, 'Could not check gateway API:');
  }
  return false;
};

/**
 * ពិនិត្យមើលស្ថានភាពការទូទាត់ប្រាក់ពី Gateway API (Poll Settlement State)
 * Endpoint: GET /api/v1/check/:md5
 * @param {string} orderId
 * @returns {Promise<{ success: boolean, paid: boolean, status: string, transactionRef?: string, payment?: object, quotaExhausted?: boolean, serviceUnavailable?: boolean, error?: string }>}
 */
export const checkGatewayPaymentStatus = async (orderId) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { orderId },
      include: { user: true },
    });

    if (!payment) {
      return { success: false, paid: false, status: 'NOT_FOUND' };
    }

    if (payment.status === 'SUCCESS') {
      return { success: true, paid: true, status: 'SUCCESS', payment };
    }

    let isPaid = false;
    let quotaExhausted = false;
    let serviceUnavailable = false;
    let retryAfterSec;
    const md5 = payment.transactionRef;
    const provider = resolvePaymentProvider();

    if (md5 && !md5.startsWith('TXN-')) {
      if (provider === 'aba_payway') {
        try {
          const abaCheck = await checkAbaTransaction({ tranId: md5 });
          if (abaCheck.serviceUnavailable) {
            serviceUnavailable = true;
          } else if (abaCheck.paid) {
            const paidAmount = abaCheck.amount !== null ? Number(abaCheck.amount) : null;
            const expectedAmount = Number(payment.amount);
            const paidCurrency = String(abaCheck.currency || payment.currency || 'USD').toUpperCase();
            const expectedCurrency = String(payment.currency || 'USD').toUpperCase();

            if (
              paidAmount !== null &&
              (!Number.isFinite(paidAmount) ||
                Math.abs(paidAmount - expectedAmount) > 0.009 ||
                paidCurrency !== expectedCurrency)
            ) {
              logger.warn(
                { orderId, md5, paidAmount, expectedAmount, paidCurrency, expectedCurrency },
                'ABA PayWay amount/currency mismatch — ignoring payment'
              );
            } else {
              isPaid = true;
              logger.info({ orderId, tranId: md5, apv: abaCheck.apv }, 'Payment verified via ABA PayWay');
            }
          }
        } catch (err) {
          serviceUnavailable = true;
          logger.warn({ error: err.message, orderId }, 'Could not check ABA PayWay transaction:');
        }
      } else if (provider === 'bakong_direct') {
        const bakongBaseUrl = String(process.env.BAKONG_API_URL || DEFAULT_BAKONG_API_URL).replace(/\/+$/, '');
        if (!bakongTokenPool.hasAnyConfiguredToken()) {
          logger.warn({ orderId }, 'BAKONG_API_TOKEN(S) not configured — cannot verify transaction via Bakong Open API');
        } else {
          const verifyCooldownMs = getBakongVerifyCooldownMs();
          const prevState = bakongVerifyStateByOrder.get(orderId);
          if (verifyCooldownMs > 0 && prevState && Date.now() < prevState.nextAllowedAt) {
            if (prevState.lastServiceUnavailable) {
              serviceUnavailable = true;
              retryAfterSec = Math.max(1, Math.ceil((prevState.nextAllowedAt - Date.now()) / 1000));
            }
            logger.info({ orderId, retryAfterSec }, 'Skipping duplicate Bakong verify call within backoff window');
          } else {
            bakongVerifyStateByOrder.set(orderId, {
              nextAllowedAt: Date.now() + verifyCooldownMs,
              consecutiveErrors: prevState?.consecutiveErrors || 0,
              lastServiceUnavailable: false,
            });
            const triedTokens = new Set();

            for (;;) {
              const token = bakongTokenPool.acquireToken(triedTokens);
              if (!token) {
                quotaExhausted = true;
                logger.error({ orderId }, 'No active Bakong API tokens available (all expired, rate-limited, or disabled)');
                notifyAdminQuotaExhausted(orderId).catch(() => {});
                break;
              }
              triedTokens.add(token);

              try {
                logger.info(
                  { md5, orderId, token: maskBakongToken(token) },
                  'Checking NBC ledger via Bakong Open API (/v1/check_transaction_by_md5)...'
                );
                const response = await fetch(`${bakongBaseUrl}/v1/check_transaction_by_md5`, {
                  method: 'POST',
                  headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                  },
                  body: JSON.stringify({ md5 }),
                  signal: AbortSignal.timeout(8000),
                });

                if (response.status === 429) {
                  bakongTokenPool.markRateLimited(token);
                  logger.warn({ orderId, token: maskBakongToken(token) }, 'Bakong API token rate-limited (429) — rotating to next token');
                  continue;
                }

                if (response.status === 401 || response.status === 403) {
                  bakongTokenPool.markInvalid(token);
                  logger.warn(
                    { response_status: response.status, orderId, token: maskBakongToken(token) },
                    'Bakong API token rejected — disabling and rotating to next token'
                  );
                  continue;
                }

                if (response.ok) {
                  bakongVerifyStateByOrder.set(orderId, {
                    nextAllowedAt: Date.now() + verifyCooldownMs,
                    consecutiveErrors: 0,
                    lastServiceUnavailable: false,
                  });
                  const status = await response.json();
                  const code = status?.responseCode ?? status?.errorCode;
                  if (Number(code) === 0 && status?.data) {
                    const paidAmount = status.data.amount !== undefined ? Number(status.data.amount) : null;
                    const expectedAmount = Number(payment.amount);
                    const paidCurrency = String(status.data.currency || payment.currency || 'USD').toUpperCase();
                    const expectedCurrency = String(payment.currency || 'USD').toUpperCase();

                    if (
                      paidAmount !== null &&
                      (!Number.isFinite(paidAmount) ||
                        Math.abs(paidAmount - expectedAmount) > 0.009 ||
                        paidCurrency !== expectedCurrency)
                    ) {
                      logger.warn(
                        { orderId, md5, paidAmount, expectedAmount, paidCurrency, expectedCurrency },
                        'Bakong amount/currency mismatch — ignoring payment'
                      );
                    } else {
                      isPaid = true;
                      bakongVerifyStateByOrder.delete(orderId);
                      logger.info({ md5, orderId, token: maskBakongToken(token) }, 'Payment verified via Bakong Open API (MD5: {md5})');
                    }
                  } else {
                    logger.info({ statusMessage: status?.responseMessage || status?.message || 'Pending transfer' }, 'Bakong payment status');
                  }
                } else {
                  const upstreamServer =
                    typeof response.headers?.get === 'function'
                      ? response.headers.get('server') || undefined
                      : undefined;
                  const upstreamVia =
                    typeof response.headers?.get === 'function'
                      ? response.headers.get('via') ||
                        response.headers.get('x-vercel-id') ||
                        response.headers.get('cf-ray') ||
                        undefined
                      : undefined;
                  const xCache =
                    typeof response.headers?.get === 'function'
                      ? response.headers.get('x-cache') || undefined
                      : undefined;
                  const retryAfterHeader =
                    typeof response.headers?.get === 'function'
                      ? response.headers.get('retry-after') || undefined
                      : undefined;
                  const responseBody =
                    typeof response.text === 'function'
                      ? (await response.text().catch(() => '')).slice(0, 300) || undefined
                      : undefined;

                  let backoffMs;
                  if (response.status >= 500) {
                    serviceUnavailable = true;
                    const consecutiveErrors = (prevState?.consecutiveErrors || 0) + 1;
                    backoffMs = computeBakongBackoffMs(consecutiveErrors, retryAfterHeader, verifyCooldownMs);
                    bakongVerifyStateByOrder.set(orderId, {
                      nextAllowedAt: Date.now() + backoffMs,
                      consecutiveErrors,
                      lastServiceUnavailable: true,
                    });
                    if (backoffMs > 0) retryAfterSec = Math.max(1, Math.ceil(backoffMs / 1000));
                  }

                  logger.warn(
                    {
                      response_status: response.status,
                      upstream_server: upstreamServer,
                      upstream_via: upstreamVia,
                      x_cache: xCache,
                      retry_after: retryAfterHeader,
                      backoff_ms: backoffMs,
                      response_body: responseBody,
                      orderId,
                    },
                    'Bakong Open API returned HTTP {response_status}'
                  );
                }
                break;
              } catch (err) {
                serviceUnavailable = true;
                const consecutiveErrors = (prevState?.consecutiveErrors || 0) + 1;
                const backoffMs = computeBakongBackoffMs(consecutiveErrors, null, verifyCooldownMs);
                bakongVerifyStateByOrder.set(orderId, {
                  nextAllowedAt: Date.now() + backoffMs,
                  consecutiveErrors,
                  lastServiceUnavailable: true,
                });
                if (backoffMs > 0) retryAfterSec = Math.max(1, Math.ceil(backoffMs / 1000));
                logger.warn({ error: err.message, backoff_ms: backoffMs, orderId, token: maskBakongToken(token) }, 'Could not check Bakong Open API:');
                break;
              }
            }
          }
        }

        if (
          !isPaid &&
          (serviceUnavailable || quotaExhausted) &&
          String(process.env.BAKONG_FALLBACK_GATEWAY || '').toLowerCase() === 'true'
        ) {
          logger.info({ orderId, md5 }, 'Falling back to external payment gateway check');
          const fallbackPaid = await checkViaExternalGateway(md5);
          if (fallbackPaid) {
            isPaid = true;
            serviceUnavailable = false;
            quotaExhausted = false;
          }
        }
      } else {
        isPaid = await checkViaExternalGateway(md5);
      }
    }

    return {
      success: true,
      paid: isPaid,
      status: isPaid ? 'SUCCESS' : payment.status,
      ...(quotaExhausted ? { quotaExhausted: true } : {}),
      ...(serviceUnavailable ? { serviceUnavailable: true } : {}),
      ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
      payment,
      transactionRef: md5,
    };
  } catch (error) {
    logger.error({ err: error }, 'Error checking payment status:');
    return { success: false, paid: false, status: 'ERROR', error: error.message };
  }
};

/**
 * Activate សមាជិកភាពក្រោយពេលបង់ប្រាក់ជោគជ័យ
 * @param {string} orderId
 * @param {string} [transactionRef]
 * @returns {Promise<{ success: boolean, payment: object, subscription: object }>}
 */
export const activateSubscription = async (orderId, transactionRef = null) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { orderId },
      include: { user: true },
    });

    if (!payment) {
      throw new Error(`រកមិនឃើញ Payment ID: ${orderId}`);
    }

    const now = new Date();
    const resolvedTransactionRef = transactionRef || payment.transactionRef || `TXN-${Date.now()}`;

    // 🔒 Atomic claim — មានតែ Request ដំបូងគត់ដែលអាចប្ដូរ PENDING ➜ SUCCESS បាន
    // ការហៅស្ទួន (Webhook ស្ទួន ឬ Webhook + Manual Check) នឹងទទួល count = 0
    const claimed = await prisma.payment.updateMany({
      where: { id: payment.id, status: 'PENDING' },
      data: {
        status: 'SUCCESS',
        paidAt: now,
        transactionRef: resolvedTransactionRef,
      },
    });

    if (claimed.count === 0) {
      if (payment.status === 'SUCCESS') {
        const existingSubscription = await prisma.subscription.findFirst({
          where: { userId: payment.userId, status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
        });

        logger.info({ orderId }, 'Payment {orderId} already activated — skipping (idempotent)');

        return {
          success: true,
          alreadyProcessed: true,
          payment,
          subscription: existingSubscription,
        };
      }

      throw new Error(`Payment ${orderId} មិនអាច Activate បានទេ (status: ${payment.status})`);
    }

    const updatedPayment = {
      ...payment,
      status: 'SUCCESS',
      paidAt: now,
      transactionRef: resolvedTransactionRef,
    };

    const existingSubscription = await prisma.subscription.findFirst({
      where: {
        userId: payment.userId,
        status: 'ACTIVE',
      },
      orderBy: { createdAt: 'desc' },
    });

    const outcome = calculateSubscriptionOutcome({
      planType: payment.planType,
      existingSubscription,
      now,
    });

    let subscription;
    if (outcome.action === 'UPDATE') {
      subscription = await prisma.subscription.update({
        where: { id: existingSubscription.id },
        data: {
          ...(outcome.planType && outcome.planType !== existingSubscription.planType
            ? { planType: outcome.planType }
            : {}),
          expireDate: outcome.expireDate,
          renewalRemindedAt: null,
          updatedAt: now,
        },
      });
    } else {
      subscription = await prisma.subscription.create({
        data: {
          userId: payment.userId,
          planType: outcome.planType,
          status: 'ACTIVE',
          startDate: now,
          expireDate: outcome.expireDate,
        },
      });
    }

    logger.info({ payment_userId: payment.userId, payment_planType: payment.planType }, 'Subscription activated for user {payment_userId} ({payment_planType})');
    return { success: true, alreadyProcessed: false, payment: updatedPayment, subscription };
  } catch (error) {
    logger.error({ err: error }, 'Error activating subscription:');
    return { success: false, error: error.message };
  }
};

/**
 * ពិនិត្យមើលថាតើ User មាន Subscription សកម្ម (Active) ឬអត់
 * @param {string|number} telegramId
 * @returns {Promise<{ hasAccess: boolean, planType?: string, expireDate?: Date }>}
 */
export const checkUserActiveSubscription = async (telegramId) => {
  try {
    const user = await prisma.user.findUnique({
      where: { telegramId: telegramId.toString() },
      include: {
        subscriptions: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!user || user.subscriptions.length === 0) {
      return { hasAccess: false };
    }

    const now = new Date();
    const lifetimeSub = user.subscriptions.find((s) => s.planType === 'LIFETIME');
    if (lifetimeSub) {
      return { hasAccess: true, planType: 'LIFETIME', expireDate: null };
    }

    const validSub = user.subscriptions.find((s) => s.expireDate && s.expireDate > now);
    if (validSub) {
      return { hasAccess: true, planType: validSub.planType, expireDate: validSub.expireDate };
    }

    const expiredIds = user.subscriptions.map((s) => s.id).filter(Boolean);
    if (expiredIds.length > 0 && typeof prisma.subscription.updateMany === 'function') {
      await prisma.subscription.updateMany({
        where: { id: { in: expiredIds } },
        data: { status: 'EXPIRED' },
      });
    } else {
      await prisma.subscription.update({
        where: { id: user.subscriptions[0].id },
        data: { status: 'EXPIRED' },
      });
    }

    return { hasAccess: false, planType: user.subscriptions[0].planType, isExpired: true };
  } catch (error) {
    logger.error({ err: error }, 'Error checking user subscription:');
    return { hasAccess: false };
  }
};

const processExpiredSubscriptionUsers = async ({
  expiredSubs,
  now,
  telegram,
  removeFromVip,
  dmText,
}) => {
  let removedCount = 0;
  for (const sub of expiredSubs) {
    const telegramId = sub.user?.telegramId;
    if (!telegramId) continue;

    const activePaid = await prisma.subscription.findFirst({
      where: {
        userId: sub.userId,
        status: 'ACTIVE',
        OR: [
          { planType: 'LIFETIME' },
          { planType: 'MONTHLY', expireDate: { gt: now } },
        ],
      },
      select: { id: true },
    });
    if (activePaid) continue;

    await upsertUserState({
      userId: sub.userId,
      currentState: USER_STATES.VIP_EXPIRED,
      lastAction: 'SUBSCRIPTION_EXPIRED',
    }).catch(() => {});

    const { removedChats } = await removeFromVip(telegramId, { telegram });
    if (removedChats > 0) removedCount += 1;

    await telegram
      .sendMessage(telegramId, dmText, {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('💳 ទិញកញ្ចប់ VIP ឥឡូវនេះ', 'btn_view_plans')],
        ]),
      })
      .catch(() => {});
  }
  return removedCount;
};

/**
 * កត់ត្រា Subscription ដែលផុតកំណត់ហើយជា EXPIRED
 * ត្រូវរត់ជា Cron ដើម្បីឱ្យស្ថិតិ VIP និង Filter ត្រឹមត្រូវ (មិនពឹងលើ Lazy Update ពេល User ចុច)
 * @param {object} [options]
 * @param {Date} [options.now]
 * @returns {Promise<{ expiredCount: number, removedCount?: number }>}
 */
export const expireSubscriptions = async ({
  now = new Date(),
  telegram = bot.telegram,
  removeFromVip = removeUserFromVipChats,
} = {}) => {
  try {
    const canFetchExpired = typeof prisma.subscription?.findMany === 'function';
    const expiredSubs = canFetchExpired
      ? await prisma.subscription.findMany({
          where: {
            status: 'ACTIVE',
            planType: 'MONTHLY',
            expireDate: { lt: now },
          },
          include: {
            user: { select: { id: true, telegramId: true } },
          },
        })
      : null;

    const result = await prisma.subscription.updateMany({
      where: {
        status: 'ACTIVE',
        planType: 'MONTHLY',
        expireDate: { lt: now },
      },
      data: { status: 'EXPIRED' },
    });

    const expiredCount = result.count ?? 0;
    if (expiredCount > 0) {
      logger.info({ expiredCount }, 'Marked {expiredCount} expired subscriptions as EXPIRED');
    }

    if (Array.isArray(expiredSubs) && expiredSubs.length > 0) {
      const removedCount = await processExpiredSubscriptionUsers({
        expiredSubs,
        now,
        telegram,
        removeFromVip,
        dmText:
          `⏰ <b>កញ្ចប់ VIP Monthly របស់អ្នកបានផុតកំណត់ហើយ!</b>\n\n` +
          `ប្រព័ន្ធបានដកសិទ្ធិចូល VIP Channel/Group ដោយស្វ័យប្រវត្តិ។\n` +
          `👉 ចុចប៊ូតុងខាងក្រោមដើម្បីបន្តសុពលភាព VIP ($4/ខែ ឬ $15/មួយជីវិត)!`,
      });
      return { expiredCount, removedCount };
    }

    return { expiredCount };
  } catch (error) {
    logger.error({ error: error.message }, 'Error expiring subscriptions:');
    return { expiredCount: 0 };
  }
};

const FREE_TRIAL_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * ពិនិត្យមើលថាតើ User ធ្លាប់ប្រើ Free Trial ១ ថ្ងៃរួចហើយឬនៅ (១ User / ១ ដង)
 */
export const hasUsedFreeTrial = async (telegramId) => {
  if (!telegramId) return { used: false, trial: null };
  try {
    const user = await prisma.user.findUnique({
      where: { telegramId: String(telegramId) },
      select: {
        id: true,
        subscriptions: {
          where: { planType: 'TRIAL' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, status: true, expireDate: true },
        },
      },
    });
    const trial = user?.subscriptions?.[0] || null;
    return { used: Boolean(trial), trial };
  } catch (error) {
    logger.warn({ error: error.message }, 'Could not check free trial history:');
    return { used: false, trial: null };
  }
};

const inFlightTrialUsers = new Set();

/**
 * បើកដំណើរការ Free Trial ១ ថ្ងៃ (24 ម៉ោង) សម្រាប់ User ម្នាក់ ១ ដង
 */
export const claimFreeTrial = async (
  telegramUser,
  {
    now = new Date(),
    getOrCreateUser = findOrCreateUser,
    checkSubscription = checkUserActiveSubscription,
    sendInvite = sendInviteLinkToUser,
  } = {}
) => {
  if (!telegramUser?.id) {
    return { ok: false, reason: 'INVALID_USER' };
  }

  const userKey = String(telegramUser.id);
  if (inFlightTrialUsers.has(userKey)) {
    return { ok: false, reason: 'IN_PROGRESS' };
  }

  inFlightTrialUsers.add(userKey);
  try {
    const subStatus = await checkSubscription(telegramUser.id);
    if (subStatus?.hasAccess) {
      return { ok: false, reason: 'ALREADY_VIP', subStatus };
    }

    const { user } = await getOrCreateUser(telegramUser);
    const existingTrial = await prisma.subscription.findFirst({
      where: { userId: user.id, planType: 'TRIAL' },
    });
    if (existingTrial) {
      return { ok: false, reason: 'ALREADY_USED', trial: existingTrial };
    }

    const expireDate = new Date(now.getTime() + FREE_TRIAL_DURATION_MS);
    const subscription = await prisma.subscription.create({
      data: {
        userId: user.id,
        planType: 'TRIAL',
        status: 'ACTIVE',
        startDate: now,
        expireDate,
      },
    });

    await upsertUserState({
      userId: user.id,
      currentState: USER_STATES.VIP_ACTIVE,
      lastAction: 'CLAIM_FREE_TRIAL',
    }).catch(() => {});

    const inviteResult = await sendInvite(telegramUser.id, 'TRIAL');
    return { ok: true, subscription, expireDate, inviteResult };
  } finally {
    inFlightTrialUsers.delete(userKey);
  }
};

/**
 * ទាញយកបញ្ជី Chat ID នៃ VIP Channel និង VIP Discussion Group ដែលកំពុង LIVE
 */
export const getActiveVipChatIds = async () => {
  const chatIds = new Set();
  try {
    const vipChannels = await prisma.channel.findMany({
      where: { role: 'VIP', status: 'LIVE' },
      select: { channelId: true, discussionChatId: true },
    });
    for (const ch of vipChannels || []) {
      if (ch.channelId) chatIds.add(String(ch.channelId));
      if (ch.discussionChatId) chatIds.add(String(ch.discussionChatId));
    }
  } catch (err) {
    logger.warn({ error: err.message }, 'Could not fetch VIP channels:');
  }

  if (chatIds.size === 0 && process.env.CHANNEL_ID) {
    chatIds.add(String(process.env.CHANNEL_ID));
  }

  return Array.from(chatIds);
};

/**
 * ដក User ចេញពី VIP Channel និង VIP Discussion Group (ban រួច unban វិញភ្លាម ដើម្បីកុំឱ្យជាប់ blacklist)
 */
export const removeUserFromVipChats = async (
  telegramId,
  { telegram = bot.telegram, chatIds: providedChatIds = null } = {}
) => {
  if (!telegramId) return { removedChats: 0 };

  const chatIds = providedChatIds ? Array.from(providedChatIds) : await getActiveVipChatIds();
  let removedChats = 0;
  const numericUserId = Number(telegramId);
  for (const chatId of chatIds) {
    try {
      await withTelegramRetry(() => telegram.banChatMember(chatId, numericUserId));
      await withTelegramRetry(() =>
        telegram.unbanChatMember(chatId, numericUserId, { only_if_banned: true })
      );
      removedChats += 1;
    } catch (err) {
      logger.warn({ telegramId, chatId, error: err.message }, 'Could not remove user {telegramId} from {chatId}:');
    }
  }

  return { removedChats };
};

/**
 * ពិនិត្យ User ១ នាក់ ហើយដកចេញពី VIP Channel/Group បើពួកគេនៅជាសមាជិកធម្មតា (member/restricted)
 */
export const ensureNonVipRemovedFromVipChats = async (
  telegramId,
  {
    telegram = bot.telegram,
    getVipChats = getActiveVipChatIds,
    removeFromVip = removeUserFromVipChats,
    vipChatIds: preloadedChatIds = null,
  } = {}
) => {
  const numericUserId = Number(telegramId);
  if (!Number.isFinite(numericUserId)) return { removed: false };

  const vipChatIds = preloadedChatIds || (await getVipChats());
  if (!vipChatIds || vipChatIds.length === 0) return { removed: false };

  for (const chatId of vipChatIds) {
    try {
      const member = await withTelegramRetry(() =>
        telegram.getChatMember(chatId, numericUserId)
      );
      if (member?.status === 'member' || member?.status === 'restricted') {
        const { removedChats } = await removeFromVip(String(telegramId), { telegram });
        return { removed: removedChats > 0, removedChats };
      }
    } catch {
      // User not in chat or chat inaccessible — continue checking remaining chats
    }
  }

  return { removed: false };
};

/**
 * ស្កេន User ដែលគ្មានសិទ្ធិ VIP (Free ឬ Expired) ក្នុង DB ហើយដកចេញពី VIP Channel/Group បើពួកគេនៅជាសមាជិក
 */
export const purgeNonVipMembersFromVipChats = async ({
  now = new Date(),
  telegram = bot.telegram,
  getVipChats = getActiveVipChatIds,
  removeFromVip = removeUserFromVipChats,
} = {}) => {
  try {
    const vipChatIds = await getVipChats();
    if (!vipChatIds || vipChatIds.length === 0) {
      return { checkedUsers: 0, removedUsers: 0 };
    }

    const nonVipUsers = await prisma.user.findMany({
      where: {
        NOT: {
          subscriptions: {
            some: {
              status: 'ACTIVE',
              OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
            },
          },
        },
      },
      select: { id: true, telegramId: true },
    });

    let removedUsers = 0;
    for (const user of nonVipUsers || []) {
      const { removed } = await ensureNonVipRemovedFromVipChats(user.telegramId, {
        telegram,
        removeFromVip,
        vipChatIds,
      });
      if (removed) removedUsers += 1;
    }

    if (removedUsers > 0) {
      logger.info(
        { checkedUsers: nonVipUsers.length, removedUsers },
        'Purged non-VIP users from VIP chats'
      );
    }

    return { checkedUsers: nonVipUsers.length, removedUsers };
  } catch (error) {
    logger.error({ error: error.message }, 'Error purging non-VIP members from VIP chats:');
    return { checkedUsers: 0, removedUsers: 0 };
  }
};

/**
 * កត់ត្រា Free Trial ១ ថ្ងៃដែលផុតកំណត់ជា EXPIRED និងដក User ចេញពី VIP Channel/Group ដោយស្វ័យប្រវត្តិ
 */
export const expireFreeTrials = async ({
  now = new Date(),
  telegram = bot.telegram,
  removeFromVip = removeUserFromVipChats,
} = {}) => {
  try {
    const expiredTrials = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        planType: 'TRIAL',
        expireDate: { lt: now },
      },
      include: {
        user: { select: { id: true, telegramId: true } },
      },
    });

    if (!expiredTrials || expiredTrials.length === 0) {
      return { expiredCount: 0, removedCount: 0 };
    }

    const trialIds = expiredTrials.map((s) => s.id);
    await prisma.subscription.updateMany({
      where: { id: { in: trialIds } },
      data: { status: 'EXPIRED' },
    });

    const removedCount = await processExpiredSubscriptionUsers({
      expiredSubs: expiredTrials,
      now,
      telegram,
      removeFromVip,
      dmText:
        `⌛ <b>VIP Free Trial ១ ថ្ងៃរបស់អ្នកបានបញ្ចប់ហើយ!</b>\n\n` +
        `ប្រព័ន្ធបានដកសិទ្ធិចូល VIP Channel/Group ដោយស្វ័យប្រវត្តិ។\n` +
        `👉 ចុចប៊ូតុងខាងក្រោមដើម្បីទិញកញ្ចប់ VIP ($4/ខែ ឬ $15/មួយជីវិត) និងចូលទស្សនាបន្ត!`,
    });

    logger.info({ expiredCount: expiredTrials.length, removedCount }, 'Expired free trials and removed users from VIP');
    return { expiredCount: expiredTrials.length, removedCount };
  } catch (error) {
    logger.error({ error: error.message }, 'Error expiring free trials:');
    return { expiredCount: 0, removedCount: 0 };
  }
};

/**
 * ផ្ញើសារជូនដំណឹងតាម Telegram Bot ទៅកាន់ User ពេលការបង់ប្រាក់ផុតកំណត់ (FAILED)
 */
export const sendPaymentFailedNotification = async (telegramId, payment) => {
  if (!telegramId) return;
  const displayAmount =
    payment.amount !== null && payment.amount !== undefined
      ? formatUsdShort(payment.amount)
      : formatUsdShort(payment.planType === 'LIFETIME' ? BASE_PRICES.LIFETIME : BASE_PRICES.MONTHLY);
  const planLabel =
    payment.planType === 'LIFETIME'
      ? `VIP Lifetime (${displayAmount})`
      : `VIP Monthly (${displayAmount})`;
  const text =
    `⏰ <b>ការបង់ប្រាក់ត្រូវបានបោះបង់ (Expired / Failed)</b>\n\n` +
    `• 🔖 <b>Order ID:</b> <code>${payment.orderId}</code>\n` +
    `• 📦 <b>កញ្ចប់:</b> ${planLabel}\n` +
    `• ❌ <b>ស្ថានភាព:</b> FAILED (ផុតកំណត់ដោយមិនទាន់បានបង់ប្រាក់)\n\n` +
    `💡 <i>ប្រសិនបើអ្នកនៅតែចង់ចូលរួម VIP Channel សូមចុចប៊ូតុងខាងក្រោមដើម្បីបង្កើត KHQR ថ្មី៖</i>`;

  try {
    await bot.telegram.sendMessage(telegramId, text, {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('💳 បង្កើត KHQR ថ្មីម្ដងទៀត', 'btn_view_plans')],
        [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
      ]),
    });
  } catch (err) {
    logger.warn({ telegramId, error: err.message }, 'Could not send payment failed notice to {telegramId}:');
  }
};

/**
 * ប្ដូរ PENDING ដែលផុតកំណត់ (15 នាទី) ទៅជា FAILED + ផ្ញើដំណឹងទៅ User
 * និងលុប FAILED ដែលមានអាយុលើស ២៤ ម៉ោងចោលដោយស្វ័យប្រវត្តិ
 */
export const cleanupExpiredPayments = async ({
  nowMs = Date.now(),
  pendingTimeoutMinutes,
  retentionDays,
  notifyUser = sendPaymentFailedNotification,
} = {}) => {
  const configuredMin = Number(process.env.PAYMENT_PENDING_TIMEOUT_MINUTES);
  const timeoutMinutes =
    pendingTimeoutMinutes ?? (Number.isFinite(configuredMin) && configuredMin > 0 ? configuredMin : 15);

  const pendingCutoff = new Date(nowMs - timeoutMinutes * 60 * 1000);

  // F18 — រក្សា FAILED payment ទុកជាប្រវត្តិសវនកម្ម (មិនលុបតាម "ដើមថ្ងៃ" ទេ)
  const configuredRetention = Number(process.env.PAYMENT_FAILED_RETENTION_DAYS);
  const keepDays =
    retentionDays ??
    (Number.isFinite(configuredRetention) && configuredRetention >= 0 ? configuredRetention : 90);
  const retentionCutoff = new Date(nowMs - keepDays * 24 * 60 * 60 * 1000);

  let expiredCount = 0;
  let deletedCount = 0;

  try {
    const expiredPending = await prisma.payment.findMany({
      where: {
        status: 'PENDING',
        createdAt: { lte: pendingCutoff },
      },
      include: {
        user: {
          select: { id: true, telegramId: true },
        },
      },
    });

    if (expiredPending.length > 0) {
      const expiredIds = expiredPending.map((p) => p.id);
      const expiredOrderIds = expiredPending.map((p) => p.orderId);

      const updateResult = await prisma.payment.updateMany({
        where: {
          id: { in: expiredIds },
          status: 'PENDING',
        },
        data: { status: 'FAILED' },
      });
      expiredCount = updateResult?.count ?? expiredPending.length;

      try {
        await prisma.userState.updateMany({
          where: { pendingOrderId: { in: expiredOrderIds } },
          data: {
            pendingOrderId: null,
            currentState: USER_STATES.IDLE,
            lastAction: 'payment_expired',
          },
        });
      } catch {
        // Ignore userState cleanup errors
      }

      for (const payment of expiredPending) {
        if (payment.user?.telegramId && typeof notifyUser === 'function') {
          await notifyUser(payment.user.telegramId, payment);
        }
      }
    }

    const deleteResult = await prisma.payment.deleteMany({
      where: {
        status: 'FAILED',
        createdAt: { lt: retentionCutoff },
      },
    });
    deletedCount = deleteResult?.count ?? 0;
  } catch (error) {
    logger.error({ error: error.message }, 'Error cleaning up expired payments:');
  }

  return { expiredCount, deletedCount };
};

let isPollingBakong = false;

/**
 * ពិនិត្យវិក្កយបត្រ PENDING ដោយស្វ័យប្រវត្តិតាម Bakong Open API (សម្រាប់ PAYMENT_PROVIDER=bakong_direct)
 * ដើម្បី Activate VIP ភ្លាមៗក្រោយអតិថិជនស្កេនបង់ប្រាក់ ទោះមិនចុចប៊ូតុងពិនិត្យក៏ដោយ។
 */
export const pollPendingBakongPayments = async ({ fulfillOrder } = {}) => {
  if (resolvePaymentProvider() !== 'bakong_direct') {
    return { checkedCount: 0, activatedCount: 0 };
  }
  if (!bakongTokenPool.hasAnyConfiguredToken()) {
    return { checkedCount: 0, activatedCount: 0 };
  }
  if (isPollingBakong) {
    return { checkedCount: 0, activatedCount: 0, skipped: true };
  }

  isPollingBakong = true;
  let checkedCount = 0;
  let activatedCount = 0;

  try {
    const configuredMin = Number(process.env.PAYMENT_PENDING_TIMEOUT_MINUTES);
    const timeoutMin = Number.isFinite(configuredMin) && configuredMin > 0 ? configuredMin : 15;
    const cutoff = new Date(Date.now() - timeoutMin * 60 * 1000);

    const pendingOrders = await prisma.payment.findMany({
      where: {
        status: 'PENDING',
        createdAt: { gt: cutoff },
        transactionRef: { not: null },
      },
      orderBy: { createdAt: 'asc' },
      take: 25,
    });

    for (const order of pendingOrders) {
      if (!order?.transactionRef || String(order.transactionRef).startsWith('TXN-')) continue;
      checkedCount += 1;

      const status = await checkGatewayPaymentStatus(order.orderId);
      if (status?.paid) {
        const activated = await activateSubscription(order.orderId, order.transactionRef);
        if (activated?.success && !activated?.alreadyProcessed) {
          activatedCount += 1;
          if (typeof fulfillOrder === 'function') {
            await fulfillOrder({
              payment: activated.payment,
              invite: activated.invite,
              isExtension: activated.isExtension,
            }).catch((err) =>
              logger.warn({ orderId: order.orderId, error: err.message }, 'Bakong auto-poll fulfillOrder error:')
            );
          }
        }
      }
    }
  } catch (error) {
    logger.warn({ error: error.message }, 'Error polling pending Bakong payments:');
  } finally {
    isPollingBakong = false;
  }

  return { checkedCount, activatedCount };
};
