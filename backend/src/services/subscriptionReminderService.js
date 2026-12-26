import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { prisma } from '../database/prisma.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { logger } from '../utils/logger.js';


/**
 * F19 — ការរំលឹកផុតកំណត់សមាជិកភាព (Subscription Expiry Reminders)
 *
 * ផ្ញើសារមួយទៅ User ដែលកញ្ចប់ MONTHLY នឹងផុតកំណត់ក្នុងរយៈពេល N ថ្ងៃខាងមុខ។
 * ប្រើ `renewalRemindedAt` ដើម្បីកុំឱ្យផ្ញើស្ទួនក្នុងរយៈពេលដូចគ្នា។
 */

export const DEFAULT_REMINDER_DAYS = 3;

const formatDate = (date) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: process.env.TZ || 'Asia/Phnom_Penh',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export const buildReminderMessage = ({ name, expireDate, daysLeft }) => {
  const safeName = escapeHtml(name || 'សមាជិក');
  return (
    `⏳ <b>សួស្តី ${safeName}!</b>\n\n` +
    `សមាជិកភាព <b>VIP Monthly</b> របស់អ្នកនឹងផុតកំណត់ក្នុង <b>${daysLeft} ថ្ងៃ</b> ` +
    `(${formatDate(expireDate)})។\n\n` +
    `💡 សូមបន្តសមាជិកភាពដើម្បីរក្សាការចូលមើល VIP Channel ដោយគ្មានការរំខាន។`
  );
};

export const buildReminderKeyboard = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback('💳 បន្តសមាជិកភាព (Renew)', 'btn_view_plans')],
    [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
  ]);

/**
 * ផ្ញើការរំលឹកទៅ Subscription ដែលជិតផុតកំណត់
 * @param {object} [options]
 * @param {Date} [options.now]
 * @param {number} [options.daysAhead]
 * @param {(subscription: object) => Promise<void>} [options.sendMessage] - សម្រាប់ test
 * @returns {Promise<{ candidates: number, sentCount: number, failedCount: number }>}
 */
export const sendSubscriptionExpiryReminders = async ({
  now = new Date(),
  daysAhead,
  sendMessage,
} = {}) => {
  const configured = Number(process.env.SUBSCRIPTION_REMINDER_DAYS);
  const windowDays =
    daysAhead ?? (Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_REMINDER_DAYS);

  const windowEnd = new Date(now.getTime() + windowDays * 24 * 60 * 60 * 1000);

  const sender =
    sendMessage ||
    (async (subscription) => {
      const text = buildReminderMessage({
        name: subscription.user?.name,
        expireDate: subscription.expireDate,
        daysLeft: subscription.daysLeft,
      });
      await withTelegramRetry(() =>
        bot.telegram.sendMessage(subscription.user.telegramId, text, {
          parse_mode: 'HTML',
          ...buildReminderKeyboard(),
        })
      );
    });

  let candidates;
  try {
    candidates = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        planType: 'MONTHLY',
        expireDate: { gt: now, lte: windowEnd },
        renewalRemindedAt: null,
        user: { isBanned: false },
      },
      include: { user: { select: { id: true, telegramId: true, name: true } } },
    });
  } catch (error) {
    logger.error({ error: error.message }, 'Could not query expiring subscriptions:');
    return { candidates: 0, sentCount: 0, failedCount: 0 };
  }

  let sentCount = 0;
  let failedCount = 0;

  for (const sub of candidates) {
    if (!sub.user?.telegramId || !sub.expireDate) continue;

    const daysLeft = Math.max(
      1,
      Math.ceil((new Date(sub.expireDate).getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
    );

    try {
      await sender({ ...sub, daysLeft });
      sentCount += 1;
      await prisma.subscription
        .update({ where: { id: sub.id }, data: { renewalRemindedAt: now } })
        .catch(() => {});
    } catch (error) {
      failedCount += 1;
      logger.warn({ sub_user_telegramId: sub.user.telegramId, error: error.message }, 'Could not send expiry reminder to {sub_user_telegramId}:');
    }
  }

  if (sentCount > 0 || failedCount > 0) {
    logger.info({ sentCount, failedCount, candidateCount: candidates.length }, 'Subscription expiry reminder batch completed');
  }

  return { candidates: candidates.length, sentCount, failedCount };
};

/**
 * គណនាចំនួនមីលីវិនាទីរហូតដល់ម៉ោងជាក់លាក់នៅថ្ងៃបន្ទាប់ (timezone របស់ server)
 * @param {Date} now
 * @param {number} hour — 0-23
 */
export const msUntilNextHour = (now, hour = 9) => {
  const next = new Date(now);
  next.setHours(hour, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
};

/**
 * ចាប់ផ្ដើម Cron ប្រចាំថ្ងៃ (ដោយគ្មាន dependency ខាងក្រៅ)
 * @param {object} [options]
 * @param {number} [options.hour=9]
 */
export const startExpiryReminderCron = ({ hour = 9 } = {}) => {
  let timer = null;

  const scheduleNext = () => {
    const delay = msUntilNextHour(new Date(), hour);
    timer = setTimeout(async () => {
      try {
        await sendSubscriptionExpiryReminders();
      } catch (error) {
        logger.error({ error: error.message }, 'Expiry reminder cron failed:');
      }
      scheduleNext();
    }, delay);
    if (typeof timer.unref === 'function') timer.unref();
  };

  scheduleNext();
  logger.info({ hour }, 'Expiry reminder cron scheduled daily at {hour}:00');
  return () => {
    if (timer) clearTimeout(timer);
  };
};
