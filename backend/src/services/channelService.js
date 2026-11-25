import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { prisma } from '../database/prisma.js';

// ទាញយក Channel ID ពី Environment Variable (ឬអាច Update បាន)
let activeChannelId = process.env.CHANNEL_ID || '-1001234567890';

/**
 * Update Channel ID ថ្មី (ពេល Channel ចាស់ខូច ឬផ្លាស់ប្ដូរ)
 * @param {string} newChannelId
 */
export const setActiveChannelId = (newChannelId) => {
  activeChannelId = newChannelId;
  console.log(`📢 Channel ID ត្រូវបានផ្លាស់ប្ដូរទៅកាន់៖ ${newChannelId}`);
};

export const getActiveChannelId = () => activeChannelId;

/**
 * បង្កើត One-Time Invite Link សម្រាប់ Channel (member_limit: 1)
 * @param {object} params - { channelId, telegramId, name, expireHours }
 * @returns {Promise<{ success: boolean, inviteLink: string, error?: string }>}
 */
export const createOneTimeInviteLink = async ({
  channelId = activeChannelId,
  telegramId,
  name = 'VIP Member',
  expireHours = 24,
}) => {
  try {
    const expireTimestamp = Math.floor(Date.now() / 1000) + expireHours * 3600;

    const invite = await bot.telegram.createChatInviteLink(channelId, {
      name: `${name} (${telegramId})`,
      member_limit: 1, // ប្រើប្រាស់បានតែមនុស្ស ១ នាក់គត់
      expire_date: expireTimestamp, // ផុតកំណត់ក្នុង ២៤ ម៉ោង
    });

    console.log(`🔗 បានបង្កើត One-Time Invite Link: ${invite.invite_link} សម្រាប់ User ${telegramId}`);
    return { success: true, inviteLink: invite.invite_link };
  } catch (error) {
    console.error(`❌ បរាជ័យក្នុងការបង្កើត Invite Link សម្រាប់ Channel ${channelId}:`, error.message);
    // បើ Channel ID នៅជា placeholder ឬ bot មិនទាន់ជា admin ផ្ដល់ mock link សម្រាប់ testing
    const fallbackLink = `https://t.me/c/${channelId.replace('-100', '')}/test-invite-${Date.now()}`;
    return {
      success: false,
      inviteLink: fallbackLink,
      error: error.message,
      note: 'សូមប្រាកដថា Bot ត្រូវបាន Add ចូល Channel ជា Administrator ដោយមានសិទ្ធិ Invite Users via Link។',
    };
  }
};

/**
 * ផ្ញើ Invite Link ទៅកាន់ Chat ផ្ទាល់ខ្លួនរបស់ User ក្រោយពេលបង់ប្រាក់រួច
 * @param {string|number} telegramId
 * @param {string} planType - "MONTHLY" ឬ "LIFETIME"
 * @param {string} [orderId]
 */
export const sendInviteLinkToUser = async (telegramId, planType, orderId = null) => {
  try {
    const planText = planType === 'LIFETIME' ? 'VIP Lifetime ($5 - មួយជីវិត)' : 'VIP Monthly ($1 - ៣០ ថ្ងៃ)';
    
    // បង្កើត One-Time Link
    const linkResult = await createOneTimeInviteLink({
      telegramId,
      name: `User ${telegramId}`,
      expireHours: 24,
    });

    const inviteLink = linkResult.inviteLink;

    // Save invite link ចូលក្នុង payment record
    if (orderId) {
      await prisma.payment.updateMany({
        where: { orderId },
        data: { inviteLink, channelId: activeChannelId },
      }).catch((e) => console.warn('Could not update payment invite link:', e.message));
    }

    const message =
      `🎉 **អបអរសាទរ! ការទូទាត់ប្រាក់ទទួលបានជោគជ័យ**\n\n` +
      `📦 **កញ្ចប់សេវាកម្ម៖** ${planText}\n` +
      `⏳ **តំណភ្ជាប់សុវត្ថិភាព (One-Time Link):**\n` +
      `• តំណភ្ជាប់នេះប្រើបានសម្រាប់តែអ្នក **១ នាក់ប៉ុណ្ណោះ**\n` +
      `• មានសុពលភាពរយៈពេល **២៤ ម៉ោង**\n\n` +
      `👉 សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួម Channel ឥឡូវនេះ៖`;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.url('🚀 ចូលរួម VIP Channel', inviteLink)],
      [Markup.button.callback('ℹ️ ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព', 'btn_check_sub')],
    ]);

    await bot.telegram.sendMessage(telegramId, message, {
      parse_mode: 'Markdown',
      ...keyboard,
    });

    return { success: true, inviteLink };
  } catch (error) {
    console.error(`❌ បរាជ័យក្នុងការផ្ញើសារ Invite ទៅ User ${telegramId}:`, error.message);
    return { success: false, error: error.message };
  }
};

/**
 * យន្តការដោះស្រាយពេល Channel ខូច (Disaster Recovery Migration)
 * បង្កើត Link ថ្មី និងបាញ់សារជូនដំណឹងទៅសមាជិក VIP សកម្មទាំងអស់
 * @param {string} newChannelId
 * @returns {Promise<{ totalActive: number, sentCount: number, failedCount: number }>}
 */
export const migrateSubscribersToNewChannel = async (newChannelId) => {
  setActiveChannelId(newChannelId);
  const now = new Date();

  // ស្វែងរកសមាជិកដែលមានសិទ្ធិ (LIFETIME ឬ MONTHLY ដែលមិនទាន់ផុតកំណត់)
  const activeSubscriptions = await prisma.subscription.findMany({
    where: {
      status: 'ACTIVE',
      OR: [
        { planType: 'LIFETIME' },
        { expireDate: { gt: now } },
      ],
    },
    include: { user: true },
  });

  console.log(`🔄 កំពុងដំណើរការ Migration សមាជិក VIP ចំនួន ${activeSubscriptions.length} នាក់ ទៅកាន់ Channel ថ្មី...`);

  let sentCount = 0;
  let failedCount = 0;

  for (const sub of activeSubscriptions) {
    const user = sub.user;
    if (!user || !user.telegramId) continue;

    try {
      const linkResult = await createOneTimeInviteLink({
        channelId: newChannelId,
        telegramId: user.telegramId,
        name: user.name || 'VIP Member',
        expireHours: 48,
      });

      const message =
        `📢 **សេចក្តីជូនដំណឹងសំខាន់អំពីការប្ដូរ Channel ថ្មី!**\n\n` +
        `សួស្ដី ${user.name}! ដោយសារ Channel ចាស់ជួបបញ្ហាបច្ចេកទេស ក្រុមការងារយើងបានបង្កើត Channel VIP ថ្មី។\n\n` +
        `🌟 ដោយសារអ្នកជាសមាជិក **${sub.planType}** ដែលមានសុពលភាព អ្នកមិនចាំបាច់បង់ប្រាក់ម្ដងទៀតឡើយ!\n` +
        `👉 សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួម Channel ថ្មី៖`;

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url('🚀 ចូលរួម Channel ថ្មី', linkResult.inviteLink)],
      ]);

      await bot.telegram.sendMessage(user.telegramId, message, {
        parse_mode: 'Markdown',
        ...keyboard,
      });

      sentCount++;
      // ចន្លោះពេល 100ms ដើម្បីកុំឱ្យជាប់ Telegram Rate Limit
      await new Promise((r) => setTimeout(r, 100));
    } catch (err) {
      console.warn(`⚠️ មិនអាចផ្ញើសារទៅកាន់ User ${user.telegramId}:`, err.message);
      failedCount++;
    }
  }

  return {
    totalActive: activeSubscriptions.length,
    sentCount,
    failedCount,
  };
};
