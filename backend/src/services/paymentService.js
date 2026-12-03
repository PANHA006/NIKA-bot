import { Markup } from 'telegraf';
import { prisma } from '../database/prisma.js';
import { bot } from '../config/bot.js';

const GATEWAY_BASE_URL = process.env.PAYMENT_GATEWAY_URL || 'https://lorndavid.online';
const GATEWAY_ACCOUNT_ID = process.env.GATEWAY_ACCOUNT_ID || 'lorn_davit@bkrt';
const GATEWAY_MERCHANT_NAME = process.env.GATEWAY_MERCHANT_NAME || 'LuyRiel Merchant';
const GATEWAY_STORE_LABEL = process.env.GATEWAY_STORE_LABEL || 'NIKA Telegram Bot';

const qrCooldownByUser = new Map();
const getQrCooldownMs = () => {
  const raw = Number(process.env.PAYMENT_QR_COOLDOWN_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 30 * 1000;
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
        data: { pendingOrderId: null, currentState: 'IDLE', lastAction: 'PAYMENT_CANCELLED' },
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
export const createPaymentInvoice = async ({ userId, planType, amount }) => {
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
        if (existingPending.planType === planType && (existingPending.qrString || existingPending.qrImage)) {
          if (userKey) qrCooldownByUser.set(userKey, Date.now());
          return {
            success: true,
            reused: true,
            payment: existingPending,
            orderId: existingPending.orderId,
            amount: Number(existingPending.amount ?? amount),
            planType: existingPending.planType,
            qrImage: existingPending.qrImage,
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
    const planName = planType === 'LIFETIME' ? 'VIP Lifetime ($5)' : 'VIP Monthly ($1)';

    // ១. កត់ត្រាព័ត៌មានបង់ប្រាក់ដំបូងក្នុង Database (Status: PENDING)
    const payment = await prisma.payment.create({
      data: {
        orderId,
        userId,
        amount,
        currency: 'USD',
        planType,
        status: 'PENDING',
      },
    });

    let qrImage = null;
    let qrString = null;
    let md5 = null;
    let deeplink = null;

    // ២. ហៅ Payment Gateway API ផ្លូវការ (/api/v1/khqr/generate)
    try {
      console.log(`🔄 កំពុងបង្កើត KHQR តាមរយៈ Gateway API (${orderId}, $${amount})...`);
      const response = await fetch(`${GATEWAY_BASE_URL}/api/v1/khqr/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          accountId: GATEWAY_ACCOUNT_ID,
          merchantName: GATEWAY_MERCHANT_NAME,
          amount: parseFloat(amount),
          currency: 'USD',
          billNumber: orderId,
          storeLabel: GATEWAY_STORE_LABEL,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        md5 = data.md5;
        qrImage = data.qrImage || data.qrDataUrl;
        qrString = data.qrString || data.qr;
        deeplink = data.deeplink;
        console.log(`✅ Gateway KHQR បង្កើតជោគជ័យ! MD5: ${md5}, Deeplink: ${deeplink ? 'មាន' : 'គ្មាន'}`);
      } else {
        console.warn(`⚠️ Gateway API returned HTTP ${response.status}`);
      }
    } catch (apiErr) {
      console.warn('⚠️ មិនអាចតភ្ជាប់ Gateway API ដោយផ្ទាល់បានទេ:', apiErr.message);
    }

    // ❌ បើ Gateway មិនផ្ដល់ QR ពិត ➜ បដិសេធ (ហាមបង្កើត QR ក្លែងក្លាយដែលស្កេនមិនបាន)
    if (!qrImage) {
      await prisma.payment
        .update({
          where: { id: payment.id },
          data: { status: 'FAILED' },
        })
        .catch((err) => console.warn('⚠️ មិនអាចកត់ត្រា Payment ជា FAILED:', err.message));

      console.error(`❌ Gateway មិនផ្ដល់ KHQR សម្រាប់ ${orderId} — បដិសេធវិក្កយបត្រ`);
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
        qrImage: qrImage?.startsWith('data:image') ? 'BASE64_IMAGE' : qrImage, // កុំ save Base64 វែងពេកចូល DB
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
    console.error('❌ Error creating payment invoice:', error);
    return { success: false, error: error.message };
  }
};

/**
 * ពិនិត្យមើលស្ថានភាពការទូទាត់ប្រាក់ពី Gateway API (Poll Settlement State)
 * Endpoint: GET /api/v1/check/:md5
 * @param {string} orderId
 * @returns {Promise<{ success: boolean, paid: boolean, status: string, transactionRef?: string, payment?: object, error?: string }>}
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
    const md5 = payment.transactionRef;

    // ហៅពិនិត្យលើ Gateway API ផ្លូវការ (/api/v1/check/:md5)
    if (md5 && !md5.startsWith('TXN-')) {
      try {
        console.log(`🔍 កំពុងផ្ទៀងផ្ទាត់លើ NBC Ledger តាមរយៈ Gateway (/api/v1/check/${md5})...`);
        const response = await fetch(`${GATEWAY_BASE_URL}/api/v1/check/${md5}`);
        
        if (response.ok) {
          const status = await response.json();
          // responseCode === 0 មានន័យថា Settlement & verified on NBC ledger
          if (status.responseCode === 0) {
            isPaid = true;
            console.log(`🎉 ការទូទាត់ត្រូវបានផ្ទៀងផ្ទាត់ជោគជ័យលើ NBC Ledger! MD5: ${md5}`);
          } else {
            console.log(`⏳ ស្ថានភាពបង់ប្រាក់៖ ${status.responseMessage || 'រង់ចាំផ្ទេរប្រាក់'}`);
          }
        }
      } catch (err) {
        console.warn('⚠️ មិនអាច Check Gateway API បានទេ:', err.message);
      }
    }

    return {
      success: true,
      paid: isPaid,
      status: isPaid ? 'SUCCESS' : payment.status,
      payment,
      transactionRef: md5,
    };
  } catch (error) {
    console.error('❌ Error checking payment status:', error);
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

        console.log(
          `ℹ️ Payment ${orderId} ត្រូវបាន Activate រួចហើយ — រំលងការបន្ថែមសុពលភាព (idempotent)`
        );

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
    });

    let subscription;
    if (existingSubscription) {
      if (existingSubscription.planType === 'LIFETIME' || payment.planType === 'LIFETIME') {
        subscription = await prisma.subscription.update({
          where: { id: existingSubscription.id },
          data: {
            planType: 'LIFETIME',
            expireDate: null,
            updatedAt: now,
          },
        });
      } else {
        const baseDate = existingSubscription.expireDate && existingSubscription.expireDate > now
          ? existingSubscription.expireDate
          : now;
        const newExpire = new Date(baseDate.getTime() + 30 * 24 * 60 * 60 * 1000);

        subscription = await prisma.subscription.update({
          where: { id: existingSubscription.id },
          data: {
            expireDate: newExpire,
            updatedAt: now,
          },
        });
      }
    } else {
      const expireDate = payment.planType === 'MONTHLY'
        ? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
        : null;

      subscription = await prisma.subscription.create({
        data: {
          userId: payment.userId,
          planType: payment.planType,
          status: 'ACTIVE',
          startDate: now,
          expireDate,
        },
      });
    }

    console.log(`✅ សមាជិកភាពត្រូវបាន Activate ដោយជោគជ័យសម្រាប់ User ID: ${payment.userId} (${payment.planType})`);
    return { success: true, alreadyProcessed: false, payment: updatedPayment, subscription };
  } catch (error) {
    console.error('❌ Error activating subscription:', error);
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
          take: 1,
        },
      },
    });

    if (!user || user.subscriptions.length === 0) {
      return { hasAccess: false };
    }

    const sub = user.subscriptions[0];
    const now = new Date();

    if (sub.planType === 'LIFETIME') {
      return { hasAccess: true, planType: 'LIFETIME', expireDate: null };
    }

    if (sub.expireDate && sub.expireDate > now) {
      return { hasAccess: true, planType: 'MONTHLY', expireDate: sub.expireDate };
    }

    await prisma.subscription.update({
      where: { id: sub.id },
      data: { status: 'EXPIRED' },
    });

    return { hasAccess: false, planType: 'MONTHLY', isExpired: true };
  } catch (error) {
    console.error('❌ Error checking user subscription:', error);
    return { hasAccess: false };
  }
};

/**
 * កត់ត្រា Subscription ដែលផុតកំណត់ហើយជា EXPIRED
 * ត្រូវរត់ជា Cron ដើម្បីឱ្យស្ថិតិ VIP និង Filter ត្រឹមត្រូវ (មិនពឹងលើ Lazy Update ពេល User ចុច)
 * @param {object} [options]
 * @param {Date} [options.now]
 * @returns {Promise<{ expiredCount: number }>}
 */
export const expireSubscriptions = async ({ now = new Date() } = {}) => {
  try {
    const result = await prisma.subscription.updateMany({
      where: {
        status: 'ACTIVE',
        planType: 'MONTHLY',
        expireDate: { lt: now },
      },
      data: { status: 'EXPIRED' },
    });

    if (result.count > 0) {
      console.log(`⏰ បានកត់ត្រា Subscription ផុតកំណត់ចំនួន ${result.count} ជា EXPIRED`);
    }

    return { expiredCount: result.count ?? 0 };
  } catch (error) {
    console.error('❌ Error expiring subscriptions:', error.message);
    return { expiredCount: 0 };
  }
};

/**
 * ផ្ញើសារជូនដំណឹងតាម Telegram Bot ទៅកាន់ User ពេលការបង់ប្រាក់ផុតកំណត់ (FAILED)
 */
export const sendPaymentFailedNotification = async (telegramId, payment) => {
  if (!telegramId) return;
  const planLabel = payment.planType === 'LIFETIME' ? 'VIP Lifetime ($5)' : 'VIP Monthly ($1)';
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
    console.warn(`⚠️ មិនអាចផ្ញើដំណឹង Payment Failed ទៅ ${telegramId}:`, err.message);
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
            currentState: 'IDLE',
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
    console.error('❌ Error cleaning up expired payments:', error.message);
  }

  return { expiredCount, deletedCount };
};
