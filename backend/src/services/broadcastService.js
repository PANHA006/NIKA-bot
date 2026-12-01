import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { prisma } from '../database/prisma.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';

const PROGRESS_UPDATE_EVERY = 50;
const SEND_DELAY_MS = 50;

/**
 * កំណត់បញ្ជី User តាម Target Group
 * @param {'ALL'|'FREE'|'VIP'} targetGroup
 * @returns {Promise<Array<object>>}
 */
export const resolveBroadcastAudience = async (targetGroup = 'ALL') => {
  const now = new Date();

  if (targetGroup === 'VIP') {
    const activeSubs = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
        user: { isBanned: false },
      },
      include: { user: true },
    });
    return activeSubs.map((s) => s.user).filter(Boolean);
  }

  if (targetGroup === 'FREE') {
    const activeSubs = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
      },
      select: { userId: true },
    });
    const vipUserIds = new Set(activeSubs.map((s) => s.userId));
    const allUsers = await prisma.user.findMany({ where: { isBanned: false } });
    return allUsers.filter((u) => !vipUserIds.has(u.id));
  }

  return prisma.user.findMany({ where: { isBanned: false } });
};

const buildExtraOptions = ({ buttonText, buttonUrl } = {}) => {
  let extraOptions = { parse_mode: 'Markdown' };
  if (buttonText && buttonUrl) {
    extraOptions = {
      ...extraOptions,
      ...Markup.inlineKeyboard([[Markup.button.url(buttonText, buttonUrl)]]),
    };
  }
  return extraOptions;
};

/**
 * ផ្ញើសារទៅ User ម្នាក់ (ជាមួយ Retry ពេល 429)
 */
export const sendBroadcastToUser = async ({ user, message, photoUrl, extraOptions }) => {
  const send = () =>
    photoUrl
      ? bot.telegram.sendPhoto(user.telegramId, photoUrl, { caption: message, ...extraOptions })
      : bot.telegram.sendMessage(user.telegramId, message, extraOptions);

  return withTelegramRetry(send);
};

/**
 * បាញ់សារផ្សាយពាណិជ្ជកម្ម (Broadcast Ad)
 * @param {object} params
 * @param {string} params.title
 * @param {string} params.message
 * @param {'ALL'|'FREE'|'VIP'} [params.targetGroup]
 * @param {string|null} [params.photoUrl]
 * @param {string|null} [params.buttonText]
 * @param {string|null} [params.buttonUrl]
 * @param {Array<object>|null} [params.audience] - បញ្ជី User ដែលគណនារួច (កុំ Query ម្ដងទៀត)
 * @param {number|null} [params.logId] - បើមាន នឹង Update BroadcastLog ដែលមានស្រាប់ (Queue mode)
 * @param {(progress: object) => Promise<void>} [params.onProgress]
 * @returns {Promise<{ success: boolean, total: number, sentCount: number, failedCount: number }>}
 */
export const broadcastAdMessage = async ({
  title,
  message,
  targetGroup = 'ALL', // "ALL", "FREE", "VIP"
  photoUrl = null,
  buttonText = null,
  buttonUrl = null,
  audience = null,
  logId = null,
  onProgress = null,
}) => {
  const usersToTarget = audience ?? (await resolveBroadcastAudience(targetGroup));
  const extraOptions = buildExtraOptions({ buttonText, buttonUrl });

  console.log(`📢 ចាប់ផ្ដើមបាញ់សារពាណិជ្ជកម្ម "${title}" ទៅកាន់ ${targetGroup} (${usersToTarget.length} នាក់)...`);

  let sentCount = 0;
  let failedCount = 0;

  const persistProgress = async (force = false) => {
    const processed = sentCount + failedCount;

    if (typeof onProgress === 'function') {
      await onProgress({ total: usersToTarget.length, sentCount, failedCount }).catch(() => {});
    }

    if (logId && (force || processed % PROGRESS_UPDATE_EVERY === 0)) {
      await prisma.broadcastLog
        .update({
          where: { id: logId },
          data: { sentCount, failedCount, total: usersToTarget.length },
        })
        .catch((err) => console.warn('⚠️ មិនអាច Update វឌ្ឍនភាព Broadcast:', err.message));
    }
  };

  for (const user of usersToTarget) {
    if (!user?.telegramId) continue;

    try {
      await sendBroadcastToUser({ user, message, photoUrl, extraOptions });
      sentCount += 1;
      // ចន្លោះពេល 50ms ការពារកុំឱ្យប៉ះពាល់ Telegram Rate Limit
      await new Promise((r) => setTimeout(r, SEND_DELAY_MS));
    } catch (err) {
      console.warn(`⚠️ បរាជ័យក្នុងការផ្ញើ Ad ទៅកាន់ ${user.telegramId}:`, err.message);
      failedCount += 1;
    }

    await persistProgress();
  }

  if (logId) {
    await prisma.broadcastLog
      .update({
        where: { id: logId },
        data: { sentCount, failedCount, total: usersToTarget.length, status: 'DONE' },
      })
      .catch((err) => console.warn('⚠️ មិនអាចបញ្ចប់ BroadcastLog:', err.message));
  } else {
    await prisma.broadcastLog
      .create({
        data: {
          title,
          message,
          targetGroup,
          status: 'DONE',
          total: usersToTarget.length,
          sentCount,
          failedCount,
        },
      })
      .catch((e) => console.warn('Could not save broadcast log:', e.message));
  }

  return {
    success: true,
    total: usersToTarget.length,
    sentCount,
    failedCount,
  };
};
