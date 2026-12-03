import { Markup } from 'telegraf';
import { prisma } from '../database/prisma.js';
import { bot } from '../config/bot.js';
import { sendInviteLinkToUser } from './channelService.js';
import { findOrCreateUser } from './userService.js';
import { upsertUserState } from './userStateService.js';
import { logger } from '../utils/logger.js';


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
      logger.info({ orderId, amount }, '🔄 កំពុងបង្កើត KHQR តាមរយៈ Gateway API ({orderId}, ${amount})...');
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
        logger.info({ md5, hasDeeplink: Boolean(deeplink) }, '✅ Gateway KHQR បង្កើតជោគជ័យ');
      } else {
        logger.warn({ response_status: response.status }, '⚠️ Gateway API returned HTTP {response_status}');
      }
    } catch (apiErr) {
      logger.warn({ apiErr_message: apiErr.message }, '⚠️ មិនអាចតភ្ជាប់ Gateway API ដោយផ្ទាល់បានទេ:');
    }

    // ❌ បើ Gateway មិនផ្ដល់ QR ពិត ➜ បដិសេធ (ហាមបង្កើត QR ក្លែងក្លាយដែលស្កេនមិនបាន)
    if (!qrImage) {
      await prisma.payment
        .update({
          where: { id: payment.id },
          data: { status: 'FAILED' },
        })
        .catch((err) => logger.warn({ error: err.message }, '⚠️ មិនអាចកត់ត្រា Payment ជា FAILED:'));

      logger.error({ orderId }, '❌ Gateway មិនផ្ដល់ KHQR សម្រាប់ {orderId} — បដិសេធវិក្កយបត្រ');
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
    logger.error({ err: error }, '❌ Error creating payment invoice:');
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
        logger.info({ md5 }, '🔍 កំពុងផ្ទៀងផ្ទាត់លើ NBC Ledger តាមរយៈ Gateway (/api/v1/check/{md5})...');
        const response = await fetch(`${GATEWAY_BASE_URL}/api/v1/check/${md5}`);
        
        if (response.ok) {
          const status = await response.json();
          // responseCode === 0 មានន័យថា Settlement & verified on NBC ledger
          if (status.responseCode === 0) {
            isPaid = true;
            logger.info({ md5 }, '🎉 ការទូទាត់ត្រូវបានផ្ទៀងផ្ទាត់ជោគជ័យលើ NBC Ledger! MD5: {md5}');
          } else {
            logger.info({ statusMessage: status.responseMessage || 'រង់ចាំផ្ទេរប្រាក់' }, '⏳ ស្ថានភាពបង់ប្រាក់');
          }
        }
      } catch (err) {
        logger.warn({ error: err.message }, '⚠️ មិនអាច Check Gateway API បានទេ:');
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
    logger.error({ err: error }, '❌ Error checking payment status:');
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

        logger.info({ orderId }, 'ℹ️ Payment {orderId} ត្រូវបាន Activate រួចហើយ — រំលងការបន្ថែមសុពលភាព (idempotent)');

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

    logger.info({ payment_userId: payment.userId, payment_planType: payment.planType }, '✅ សមាជិកភាពត្រូវបាន Activate ដោយជោគជ័យសម្រាប់ User ID: {payment_userId} ({payment_planType})');
    return { success: true, alreadyProcessed: false, payment: updatedPayment, subscription };
  } catch (error) {
    logger.error({ err: error }, '❌ Error activating subscription:');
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
      return { hasAccess: true, planType: sub.planType, expireDate: sub.expireDate };
    }

    await prisma.subscription.update({
      where: { id: sub.id },
      data: { status: 'EXPIRED' },
    });

    return { hasAccess: false, planType: sub.planType, isExpired: true };
  } catch (error) {
    logger.error({ err: error }, '❌ Error checking user subscription:');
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
      currentState: 'VIP_EXPIRED',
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
      logger.info({ expiredCount }, '⏰ បានកត់ត្រា Subscription ផុតកំណត់ចំនួន {expiredCount} ជា EXPIRED');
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
          `👉 ចុចប៊ូតុងខាងក្រោមដើម្បីបន្តសុពលភាព VIP ($1/ខែ ឬ $5/មួយជីវិត)!`,
      });
      return { expiredCount, removedCount };
    }

    return { expiredCount };
  } catch (error) {
    logger.error({ error: error.message }, '❌ Error expiring subscriptions:');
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
    logger.warn({ error: error.message }, '⚠️ មិនអាចពិនិត្យប្រវត្តិ Free Trial បានទេ:');
    return { used: false, trial: null };
  }
};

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
    currentState: 'VIP_ACTIVE',
    lastAction: 'CLAIM_FREE_TRIAL',
  }).catch(() => {});

  const inviteResult = await sendInvite(telegramUser.id, 'TRIAL');
  return { ok: true, subscription, expireDate, inviteResult };
};

/**
 * ដក User ចេញពី VIP Channel និង VIP Discussion Group (ban រួច unban វិញភ្លាម ដើម្បីកុំឱ្យជាប់ blacklist)
 */
export const removeUserFromVipChats = async (telegramId, { telegram = bot.telegram } = {}) => {
  if (!telegramId) return { removedChats: 0 };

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
    logger.warn({ error: err.message }, '⚠️ មិនអាចទាញបញ្ជី VIP Channels សម្រាប់ដក User:');
  }

  if (chatIds.size === 0 && process.env.CHANNEL_ID) {
    chatIds.add(String(process.env.CHANNEL_ID));
  }

  let removedChats = 0;
  const numericUserId = Number(telegramId);
  for (const chatId of chatIds) {
    try {
      await telegram.banChatMember(chatId, numericUserId);
      await telegram.unbanChatMember(chatId, numericUserId, { only_if_banned: true });
      removedChats += 1;
    } catch (err) {
      logger.warn({ telegramId, chatId, error: err.message }, '⚠️ មិនអាចដក User {telegramId} ចេញពី {chatId}:');
    }
  }

  return { removedChats };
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
        `👉 ចុចប៊ូតុងខាងក្រោមដើម្បីទិញកញ្ចប់ VIP ($1/ខែ ឬ $5/មួយជីវិត) និងចូលទស្សនាបន្ត!`,
    });

    logger.info({ expiredCount: expiredTrials.length, removedCount }, '⏰ បានបិទ Free Trial ផុតកំណត់ និងដកចេញពី VIP');
    return { expiredCount: expiredTrials.length, removedCount };
  } catch (error) {
    logger.error({ error: error.message }, '❌ Error expiring free trials:');
    return { expiredCount: 0, removedCount: 0 };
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
    logger.warn({ telegramId, error: err.message }, '⚠️ មិនអាចផ្ញើដំណឹង Payment Failed ទៅ {telegramId}:');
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
    logger.error({ error: error.message }, '❌ Error cleaning up expired payments:');
  }

  return { expiredCount, deletedCount };
};
