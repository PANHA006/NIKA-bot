import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { prisma } from '../database/prisma.js';

// ទាញយក Channel ID ពី Environment Variable (ឬអាច Update បាន)
let activeChannelId = process.env.CHANNEL_ID || '-1005691131194';
export const SERVICE_CHANNEL_ID = process.env.SERVICE_CHANNEL_ID || '-1005971383525';
export const FREE_CHANNEL_ID = process.env.FREE_CHANNEL_ID || '-1006016542925';

const publicInviteLinkCache = new Map();

const escapeHtml = (value) => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

/**
 * លាក់តួអក្សរខ្លះដើម្បីរក្សាឯកជនភាព (ឧ. Ni***, us***, 721***67)
 */
export const maskText = (value, visibleStart = 2, visibleEnd = 0) => {
  const str = String(value ?? '').trim();
  if (!str) return '***';
  if (str.length <= visibleStart + visibleEnd) {
    return `${str.slice(0, 1)}***`;
  }
  const start = str.slice(0, visibleStart);
  const end = visibleEnd > 0 ? str.slice(-visibleEnd) : '';
  return `${start}***${end}`;
};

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
    const fallbackLink = `https://t.me/c/${channelId.replace('-100', '')}/test-invite-${Date.now()}`;
    return {
      success: false,
      inviteLink: fallbackLink,
      error: error.message,
    };
  }
};

/**
 * ផ្ញើ Invite Link ទៅកាន់ Chat ផ្ទាល់ខ្លួនរបស់ User ក្រោយពេលបង់ប្រាក់រួច (រចនាបថ Blockquote & Emojis)
 * @param {string|number} telegramId
 * @param {string} planType - "MONTHLY" ឬ "LIFETIME"
 * @param {string} [orderId]
 */
export const sendInviteLinkToUser = async (telegramId, planType, orderId = null) => {
  try {
    const planText = planType === 'LIFETIME' ? '👑 VIP Lifetime ($5 - មួយជីវិត)' : '🌟 VIP Monthly ($1 - ៣០ ថ្ងៃ)';
    
    // បង្កើត One-Time Link
    const linkResult = await createOneTimeInviteLink({
      telegramId,
      name: `User ${telegramId}`,
      expireHours: 24,
    });

    const inviteLink = linkResult.inviteLink;

    if (orderId) {
      await prisma.payment.updateMany({
        where: { orderId },
        data: { inviteLink, channelId: activeChannelId },
      }).catch((e) => console.warn('Could not update payment invite link:', e.message));
    }

    const message =
      `🎉 <b>អបអរសាទរ! ការទូទាត់ប្រាក់ទទួលបានជោគជ័យ 🎁</b>\n\n` +
      `<blockquote>` +
      `📦 <b>កញ្ចប់សេវាកម្ម:</b> ${planText}\n` +
      `🔒 <b>សុវត្ថិភាព:</b> តំណភ្ជាប់ប្រើបានសម្រាប់តែអ្នក ១ នាក់គត់\n` +
      `⏳ <b>សុពលភាព Link:</b> រយៈពេល ២៤ ម៉ោង\n` +
      `⚡ <b>ការធានា:</b> អាចចូល Channel ថ្មីបានរហូតតាម /mychannel` +
      `</blockquote>\n\n` +
      `👉 <b>សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួម Channel ឥឡូវនេះ៖</b>`;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.url('🚀 ចូលរួម VIP Channel ឥឡូវនេះ', inviteLink)],
      [Markup.button.callback('ℹ️ ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព', 'btn_check_sub')],
    ]);

    await bot.telegram.sendMessage(telegramId, message, {
      parse_mode: 'HTML',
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
 * @param {string} newChannelId
 */
export const migrateSubscribersToNewChannel = async (newChannelId) => {
  setActiveChannelId(newChannelId);
  const now = new Date();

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
        `📢 <b>សេចក្តីជូនដំណឹងសំខាន់អំពីការប្ដូរ Channel ថ្មី! 🎁</b>\n\n` +
        `សួស្ដី ${user.name}! ដោយសារ Channel ចាស់ជួបបញ្ហាបច្ចេកទេស ក្រុមការងារយើងបានបង្កើត Channel VIP ថ្មី។\n\n` +
        `<blockquote>` +
        `🌟 <b>ស្ថានភាព:</b> សមាជិក VIP សកម្ម (${sub.planType})\n` +
        `💎 <b>សិទ្ធិពិសេស:</b> មិនចាំបាច់បង់ប្រាក់ម្ដងទៀតឡើយ!\n` +
        `⚡ <b>Channel ថ្មី:</b> ដំណើរការពេញលេញ` +
        `</blockquote>\n\n` +
        `👉 <b>សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួម Channel ថ្មី៖</b>`;

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url('🚀 ចូលរួម Channel ថ្មី', linkResult.inviteLink)],
      ]);

      await bot.telegram.sendMessage(user.telegramId, message, {
        parse_mode: 'HTML',
        ...keyboard,
      });

      sentCount++;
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

/**
 * ទាញយក Invite Link សម្រាប់ Channel ឥតគិតថ្លៃ (ប្រើ cache ដើម្បីកុំឱ្យយឺត)
 */
export const getPublicChannelLink = async (channelId, telegram = bot.telegram) => {
  if (publicInviteLinkCache.has(channelId)) {
    return publicInviteLinkCache.get(channelId);
  }

  try {
    const inviteLink = await telegram.exportChatInviteLink(channelId);
    if (inviteLink) {
      publicInviteLinkCache.set(channelId, inviteLink);
      return inviteLink;
    }
  } catch (err) {
    console.warn(`⚠️ មិនអាចទាញ Invite Link សម្រាប់ Channel ${channelId}:`, err.message);
  }

  return `https://t.me/c/${String(channelId).replace('-100', '')}`;
};

/**
 * ទាញយក Link សម្រាប់ Channel ឥតគិតថ្លៃទាំង ២ (NIKA sevice & NIKA free)
 */
export const getFreeChannelLinks = async (telegram = bot.telegram) => {
  const [serviceUrl, freeUrl] = await Promise.all([
    getPublicChannelLink(SERVICE_CHANNEL_ID, telegram),
    getPublicChannelLink(FREE_CHANNEL_ID, telegram),
  ]);

  return { serviceUrl, freeUrl };
};

/**
 * បង្កើតសារវិក្កយបត្រ (Receipt) ដែលលាក់ព័ត៌មានផ្ទាល់ខ្លួនខ្លះសម្រាប់ Channel NIKA sevice
 */
export const buildServiceReceiptMessage = ({ user, payment, orderId }) => {
  const maskedName = escapeHtml(maskText(user?.name || 'User', 2, 0));
  const maskedUsername = user?.username ? `@${escapeHtml(maskText(user.username, 2, 0))}` : 'មិនមាន';
  const maskedTgId = escapeHtml(maskText(user?.telegramId || '', 3, 2));
  const planLabel = payment?.planType === 'LIFETIME' ? '👑 VIP Lifetime ($5)' : '🌟 VIP Monthly ($1)';
  const amount = Number(payment?.amount ?? (payment?.planType === 'LIFETIME' ? 5 : 1)).toFixed(2);
  const paidDate = new Date(payment?.paidAt || Date.now()).toLocaleString('km-KH');

  return (
    `🧾 <b>វិក្កយបត្របង់ប្រាក់ថ្មី (VIP Receipt) ✅</b>\n\n` +
    `<blockquote>` +
    `👤 <b>អតិថិជន:</b> ${maskedName}\n` +
    `🔖 <b>Username:</b> ${maskedUsername}\n` +
    `🆔 <b>Telegram ID:</b> <code>${maskedTgId}</code>\n` +
    `📦 <b>កញ្ចប់:</b> ${planLabel}\n` +
    `💲 <b>តម្លៃ:</b> $${amount} USD\n` +
    `🔢 <b>Order ID:</b> <code>${escapeHtml(orderId || payment?.orderId || 'N/A')}</code>\n` +
    `⏰ <b>កាលបរិច្ឆេទ:</b> ${paidDate}\n` +
    `⚡ <b>ស្ថានភាព:</b> ✅ PAID (Verified)` +
    `</blockquote>`
  );
};

/**
 * ផ្ញើវិក្កយបត្រទៅ Channel NIKA sevice (-1005971383525) ក្រោយពេលបង់ប្រាក់ជោគជ័យ
 */
export const sendPaymentReceiptToServiceChannel = async (
  { user, payment, orderId },
  telegram = bot.telegram,
  channelId = SERVICE_CHANNEL_ID
) => {
  try {
    const message = buildServiceReceiptMessage({ user, payment, orderId });
    await telegram.sendMessage(channelId, message, { parse_mode: 'HTML' });
    return { success: true };
  } catch (error) {
    console.warn(`⚠️ មិនអាចផ្ញើ Receipt ទៅ NIKA sevice (${channelId}):`, error.message);
    return { success: false, error: error.message };
  }
};

/**
 * Post Video Title, Thumbnail និង Description ទៅ Channel NIKA free (-1006016542925)
 */
export const postVideoToFreeChannel = async (
  { videoTitle, videoThumbnail, description },
  telegram = bot.telegram,
  channelId = FREE_CHANNEL_ID
) => {
  const safeTitle = escapeHtml(videoTitle);
  const safeDesc = description ? `\n\n${escapeHtml(description)}` : '';
  const caption = `🎬 <b>${safeTitle}</b>${safeDesc}`;

  try {
    await telegram.sendPhoto(channelId, videoThumbnail, {
      caption,
      parse_mode: 'HTML',
    });
    return { success: true, method: 'photo' };
  } catch (photoError) {
    console.warn(`⚠️ មិនអាចផ្ញើ Photo ទៅ NIKA free (${channelId}), សាកល្បង text:`, photoError.message);
    try {
      await telegram.sendMessage(
        channelId,
        `${caption}\n\n🖼️ <a href="${escapeHtml(videoThumbnail)}">មើលរូបភាព Thumbnail</a>`,
        { parse_mode: 'HTML' }
      );
      return { success: true, method: 'message' };
    } catch (msgError) {
      console.warn(`⚠️ មិនអាចផ្ញើសារទៅ NIKA free (${channelId}):`, msgError.message);
      return { success: false, error: msgError.message };
    }
  }
};
