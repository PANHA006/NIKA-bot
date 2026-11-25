import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { prisma } from '../database/prisma.js';

/**
 * ផ្ញើសារផ្សាយពាណិជ្ជកម្ម (Broadcast Ad) ទៅកាន់ Users
 * @param {object} params - { title, message, targetGroup, photoUrl, buttonText, buttonUrl }
 * @returns {Promise<{ success: boolean, sentCount: number, failedCount: number, total: number }>}
 */
export const broadcastAdMessage = async ({
  title,
  message,
  targetGroup = 'ALL', // "ALL", "FREE", "VIP"
  photoUrl = null,
  buttonText = null,
  buttonUrl = null,
}) => {
  const now = new Date();

  // ១. ចម្រាញ់ Users តាម Target Group
  let usersToTarget = [];

  if (targetGroup === 'VIP') {
    // យកតែ Users ដែលមាន Active Subscription
    const activeSubs = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
      },
      include: { user: true },
    });
    usersToTarget = activeSubs.map((s) => s.user).filter(Boolean);
  } else if (targetGroup === 'FREE') {
    // យក Users ទាំងអស់ ដកអ្នកដែលមាន Active VIP ចេញ
    const activeSubs = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
      },
      select: { userId: true },
    });
    const vipUserIds = new Set(activeSubs.map((s) => s.userId));

    const allUsers = await prisma.user.findMany();
    usersToTarget = allUsers.filter((u) => !vipUserIds.has(u.id));
  } else {
    // ALL Users
    usersToTarget = await prisma.user.findMany();
  }

  console.log(`📢 ចាប់ផ្ដើមបាញ់សារពាណិជ្ជកម្ម "${title}" ទៅកាន់ ${targetGroup} (${usersToTarget.length} នាក់)...`);

  let sentCount = 0;
  let failedCount = 0;

  // រៀបចំ Keyboard បើមានប៊ូតុងភ្ជាប់មកជាមួយ
  let extraOptions = { parse_mode: 'Markdown' };
  if (buttonText && buttonUrl) {
    extraOptions = {
      ...extraOptions,
      ...Markup.inlineKeyboard([[Markup.button.url(buttonText, buttonUrl)]]),
    };
  }

  for (const user of usersToTarget) {
    if (!user.telegramId) continue;

    try {
      if (photoUrl) {
        await bot.telegram.sendPhoto(user.telegramId, photoUrl, {
          caption: message,
          ...extraOptions,
        });
      } else {
        await bot.telegram.sendMessage(user.telegramId, message, extraOptions);
      }
      sentCount++;
      // ចន្លោះពេល 50ms ការពារកុំឱ្យប៉ះពាល់ Telegram Rate Limit
      await new Promise((r) => setTimeout(r, 50));
    } catch (err) {
      console.warn(`⚠️ បរាជ័យក្នុងការផ្ញើ Ad ទៅកាន់ ${user.telegramId}:`, err.message);
      failedCount++;
    }
  }

  // កត់ត្រាចូល Database Table broadcast_logs
  await prisma.broadcastLog.create({
    data: {
      title,
      message,
      targetGroup,
      sentCount,
      failedCount,
    },
  }).catch((e) => console.warn('Could not save broadcast log:', e.message));

  return {
    success: true,
    total: usersToTarget.length,
    sentCount,
    failedCount,
  };
};
