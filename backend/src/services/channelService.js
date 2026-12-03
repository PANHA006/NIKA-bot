import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { prisma } from '../database/prisma.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { logger } from '../utils/logger.js';

import {
  applyCommentOnlyGroupPermissions,
  isContentProtectionEnabled,
} from '../utils/groupModeration.js';

// ទាញយក Channel ID ពី Environment Variable (ឬ Database `channels` table)
let activeChannelId = process.env.CHANNEL_ID?.trim() || null;
export const SERVICE_CHANNEL_ID = process.env.SERVICE_CHANNEL_ID?.trim() || null;
export const FREE_CHANNEL_ID = process.env.FREE_CHANNEL_ID?.trim() || null;
export const STORAGE_CHANNEL_ID = process.env.STORAGE_CHANNEL_ID?.trim() || null;
let activeServiceChannelId = SERVICE_CHANNEL_ID;
let activeFreeChannelId = FREE_CHANNEL_ID;
let activeStorageChannelId = STORAGE_CHANNEL_ID;
let activeBackupChannelId = process.env.BACKUP_CHANNEL_ID?.trim() || null;

const publicInviteLinkCache = new Map();
const channelDiscussionCache = new Map();

// F15 — Negative cache: ចងចាំ Channel ដែល getChat បរាជ័យ ៥ នាទី
// (Channel ត្រូវ Ban ឬ Bot ត្រូវគេដកចេញ) ដើម្បីកុំឱ្យ dashboard poll វាយ Telegram ច្រើនដង
const CHAT_LOOKUP_FAILURE_TTL_MS = 5 * 60 * 1000;
const chatLookupFailureCache = new Map();

export const isChatLookupFailing = (channelId, nowMs = Date.now()) => {
  const entry = chatLookupFailureCache.get(String(channelId));
  if (!entry) return false;
  if (entry.expiresAt <= nowMs) {
    chatLookupFailureCache.delete(String(channelId));
    return false;
  }
  return true;
};

export const markChatLookupFailure = (channelId, nowMs = Date.now()) => {
  chatLookupFailureCache.set(String(channelId), {
    expiresAt: nowMs + CHAT_LOOKUP_FAILURE_TTL_MS,
  });
};

export const clearChatLookupFailure = (channelId) => {
  chatLookupFailureCache.delete(String(channelId));
};

export const clearChannelCaches = () => {
  chatLookupFailureCache.clear();
  channelDiscussionCache.clear();
};

export const getChannelDiscussionId = (channelId) =>
  channelDiscussionCache.get(String(channelId)) || null;

export const setChannelDiscussionId = (channelId, linkedChatId) => {
  if (linkedChatId) {
    channelDiscussionCache.set(String(channelId), String(linkedChatId));
    clearChatLookupFailure(channelId);
  } else {
    channelDiscussionCache.delete(String(channelId));
  }
};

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
  logger.info({ newChannelId }, '📢 Channel ID ត្រូវបានផ្លាស់ប្ដូរទៅកាន់៖ {newChannelId}');
};

export const getActiveChannelId = () => activeChannelId;
export const getActiveServiceChannelId = () => activeServiceChannelId;
export const getActiveFreeChannelId = () => activeFreeChannelId;
export const getActiveStorageChannelId = () => activeStorageChannelId;
export const getActiveBackupChannelId = () => activeBackupChannelId;
export const setActiveStorageChannelId = (id) => {
  activeStorageChannelId = id ? String(id).trim() : null;
};

/**
 * Seed default channels from .env into the channels table if empty.
 */
export const seedDefaultChannelsIfEmpty = async () => {
  try {
    const count = await prisma.channel.count();
    if (count > 0) {
      if (activeStorageChannelId) {
        const storageCount = await prisma.channel.count({ where: { role: 'STORAGE' } });
        if (storageCount === 0) {
          await prisma.channel.upsert({
            where: { channelId: activeStorageChannelId },
            update: {},
            create: {
              name: 'NIKA Video Storage',
              channelId: activeStorageChannelId,
              role: 'STORAGE',
              status: 'LIVE',
              isActive: true,
              description: 'Channel សម្រាប់ផ្ទុកឯកសារវីដេអូ (Database Storage)',
            },
          });
        }
      }
      return;
    }

    const defaults = [];
    if (activeChannelId) {
      defaults.push({
        name: 'NIKA VIP Channel',
        channelId: activeChannelId,
        role: 'VIP',
        status: 'LIVE',
        isActive: true,
        description: 'Channel សម្រាប់សមាជិក VIP ($1/mo, $5/Lifetime)',
      });
    }
    if (activeServiceChannelId) {
      defaults.push({
        name: 'NIKA Service Receipt',
        channelId: activeServiceChannelId,
        role: 'SERVICE',
        status: 'LIVE',
        isActive: true,
        description: 'Channel សម្រាប់ផ្ញើវិក្កយបត្របង់ប្រាក់ (NIKA Service)',
      });
    }
    if (activeFreeChannelId) {
      defaults.push({
        name: 'NIKA Free Video',
        channelId: activeFreeChannelId,
        role: 'FREE',
        status: 'LIVE',
        isActive: true,
        description: 'Channel សម្រាប់បង្ហោះ Video Thumbnails ឥតគិតថ្លៃ',
      });
    }

    if (process.env.BACKUP_CHANNEL_ID?.trim()) {
      defaults.push({
        name: 'NIKA Backup',
        channelId: process.env.BACKUP_CHANNEL_ID.trim(),
        role: 'BACKUP',
        status: 'LIVE',
        isActive: true,
        description: 'Channel បម្រុងសម្រាប់ Failover ពេល Channel សំខាន់ត្រូវបាន Ban',
      });
    }

    if (activeStorageChannelId) {
      defaults.push({
        name: 'NIKA Video Storage',
        channelId: activeStorageChannelId,
        role: 'STORAGE',
        status: 'LIVE',
        isActive: true,
        description: 'Channel សម្រាប់ផ្ទុកឯកសារវីដេអូ (Database Storage)',
      });
    }

    for (const ch of defaults) {
      await prisma.channel.upsert({
        where: { channelId: ch.channelId },
        update: {},
        create: ch,
      });
    }
  } catch (err) {
    logger.warn({ error: err.message }, '⚠️ Could not seed default channels:');
  }
};

/**
 * Load active LIVE channel IDs from database into memory on startup.
 */
export const loadActiveChannelsFromDb = async () => {
  try {
    const liveChannels = await prisma.channel.findMany({
      where: { status: 'LIVE', isActive: true },
      orderBy: { updatedAt: 'desc' },
    });
    for (const ch of liveChannels) {
      if (ch.role === 'VIP') activeChannelId = ch.channelId;
      if (ch.role === 'SERVICE') activeServiceChannelId = ch.channelId;
      if (ch.role === 'FREE') activeFreeChannelId = ch.channelId;
      if (ch.role === 'STORAGE') activeStorageChannelId = ch.channelId;
      if (ch.role === 'BACKUP') activeBackupChannelId = ch.channelId;
      if (ch.discussionChatId) {
        setChannelDiscussionId(ch.channelId, ch.discussionChatId);
      }
    }
  } catch (err) {
    logger.warn({ error: err.message }, '⚠️ Could not load active channels from DB:');
  }
};

/**
 * Recover / failover any channel role (VIP, SERVICE, FREE) to a new or Backup channel ID.
 */
export const recoverChannelByRole = async ({ targetRole = 'VIP', newChannelId }) => {
  const role = String(targetRole || 'VIP').trim().toUpperCase();
  const cleanId = String(newChannelId || '').trim();

  if (!['VIP', 'SERVICE', 'FREE', 'STORAGE', 'BACKUP'].includes(role)) {
    throw new Error('Invalid targetRole (must be VIP, SERVICE, FREE, STORAGE, or BACKUP)');
  }
  if (!cleanId) {
    throw new Error('newChannelId is required');
  }

  // Mark old active channels of this role as BANNED
  await prisma.channel.updateMany({
    where: { role, isActive: true },
    data: { status: 'BANNED', isActive: false },
  });

  // Activate or create the replacement channel
  const existing = await prisma.channel.findUnique({ where: { channelId: cleanId } });
  if (existing) {
    await prisma.channel.update({
      where: { channelId: cleanId },
      data: { role, status: 'LIVE', isActive: true },
    });
  } else {
    await prisma.channel.create({
      data: {
        name: `NIKA ${role} (Recovered)`,
        channelId: cleanId,
        role,
        status: 'LIVE',
        isActive: true,
        description: `Recovered ${role} Channel`,
      },
    });
  }

  if (role === 'VIP') {
    const migration = await migrateSubscribersToNewChannel(cleanId);
    return { role, newChannelId: cleanId, ...migration };
  }

  if (role === 'SERVICE') {
    activeServiceChannelId = cleanId;
    publicInviteLinkCache.clear();
  } else if (role === 'FREE') {
    activeFreeChannelId = cleanId;
    publicInviteLinkCache.clear();
  } else if (role === 'STORAGE') {
    activeStorageChannelId = cleanId;
  } else if (role === 'BACKUP') {
    activeBackupChannelId = cleanId;
  }

  return { role, newChannelId: cleanId, totalActive: 0, sentCount: 0, failedCount: 0 };
};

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
  if (!channelId) {
    logger.warn('⚠️ មិនទាន់បានកំណត់ VIP CHANNEL_ID — មិនអាចបង្កើត Invite Link បានទេ');
    return {
      success: false,
      inviteLink: null,
      error: 'VIP Channel ID not configured',
    };
  }

  try {
    const expireTimestamp = Math.floor(Date.now() / 1000) + expireHours * 3600;

    const invite = await bot.telegram.createChatInviteLink(channelId, {
      name: `${name} (${telegramId})`,
      member_limit: 1, // ប្រើប្រាស់បានតែមនុស្ស ១ នាក់គត់
      expire_date: expireTimestamp, // ផុតកំណត់ក្នុង ២៤ ម៉ោង
    });

    logger.info({ invite_invite_link: invite.invite_link, telegramId }, '🔗 បានបង្កើត One-Time Invite Link: {invite_invite_link} សម្រាប់ User {telegramId}');
    return { success: true, inviteLink: invite.invite_link };
  } catch (error) {
    logger.error({ channelId, error: error.message }, '❌ បរាជ័យក្នុងការបង្កើត Invite Link សម្រាប់ Channel {channelId}:');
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
 * @param {string} planType - "TRIAL", "MONTHLY" ឬ "LIFETIME"
 * @param {string} [orderId]
 */
export const sendInviteLinkToUser = async (telegramId, planType, orderId = null) => {
  try {
    const planText =
      planType === 'LIFETIME'
        ? '👑 VIP Lifetime ($5 - មួយជីវិត)'
        : planType === 'TRIAL'
          ? '🎁 VIP Free Trial (១ ថ្ងៃ / ២៤ ម៉ោង)'
          : '🌟 VIP Monthly ($1 - ៣០ ថ្ងៃ)';
    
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
      }).catch((e) => logger.warn({ e_message: e.message }, 'Could not update payment invite link:'));
    }

    const headerLine =
      planType === 'TRIAL'
        ? `🎁 <b>សូមស្វាគមន៍! VIP Free Trial ១ ថ្ងៃត្រូវបានបើកដំណើរការ!</b>\n\n`
        : `🎉 <b>អបអរសាទរ! ការទូទាត់ប្រាក់ទទួលបានជោគជ័យ 🎁</b>\n\n`;

    const message =
      headerLine +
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
    logger.error({ telegramId, error: error.message }, '❌ បរាជ័យក្នុងការផ្ញើសារ Invite ទៅ User {telegramId}:');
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

  logger.info({ memberCount: activeSubscriptions.length }, '🔄 កំពុងដំណើរការ Migration សមាជិក VIP ទៅកាន់ Channel ថ្មី...');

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
      logger.warn({ user_telegramId: user.telegramId, error: err.message }, '⚠️ មិនអាចផ្ញើសារទៅកាន់ User {user_telegramId}:');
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
  if (!channelId) return null;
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
    logger.warn({ channelId, error: err.message }, '⚠️ មិនអាចទាញ Invite Link សម្រាប់ Channel {channelId}:');
  }

  return `https://t.me/c/${String(channelId).replace('-100', '')}`;
};

/**
 * ទាញយក Link សម្រាប់ Channel ឥតគិតថ្លៃទាំង ២ (NIKA sevice & NIKA free)
 */
export const getFreeChannelLinks = async (telegram = bot.telegram) => {
  const [serviceUrl, freeUrl] = await Promise.all([
    getPublicChannelLink(activeServiceChannelId, telegram),
    getPublicChannelLink(activeFreeChannelId, telegram),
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
  channelId = activeServiceChannelId
) => {
  if (!channelId) {
    logger.warn('⚠️ មិនទាន់បានកំណត់ SERVICE_CHANNEL_ID — រំលងការផ្ញើ Receipt');
    return { success: false, error: 'Service Channel ID not configured' };
  }

  try {
    const message = buildServiceReceiptMessage({ user, payment, orderId });
    await telegram.sendMessage(channelId, message, { parse_mode: 'HTML' });
    return { success: true };
  } catch (error) {
    logger.warn({ channelId, error: error.message }, '⚠️ មិនអាចផ្ញើ Receipt ទៅ NIKA sevice ({channelId}):');
    return { success: false, error: error.message };
  }
};

export const buildVideoCaption = (videoTitle, description) => {
  const safeTitle = escapeHtml(videoTitle);
  const safeDesc = description ? `\n\n${escapeHtml(description)}` : '';
  return `🎬 <b>${safeTitle}</b>${safeDesc}`;
};

export const parseMediaInput = (videoThumbnail) => {
  const dataUrlMatch =
    typeof videoThumbnail === 'string'
      ? videoThumbnail.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/)
      : null;

  const mediaInput = dataUrlMatch
    ? {
        source: Buffer.from(dataUrlMatch[2], 'base64'),
        filename: `thumbnail.${dataUrlMatch[1] === 'jpeg' ? 'jpg' : dataUrlMatch[1]}`,
      }
    : videoThumbnail;

  return { mediaInput, isDataUrl: Boolean(dataUrlMatch) };
};

let cachedBotUsername = process.env.BOT_USERNAME?.replace(/^@/, '').trim() || null;

const resolveFreeActionUrls = async (telegram = bot.telegram) => {
  if (!cachedBotUsername) {
    if (bot?.botInfo?.username) {
      cachedBotUsername = bot.botInfo.username;
    } else if (typeof telegram?.getMe === 'function') {
      const me = await telegram.getMe().catch(() => null);
      if (me?.username) cachedBotUsername = me.username;
    }
  }
  const username = cachedBotUsername || 'nika_plus_bot';
  const botUrl = `https://t.me/${username}?start=buy_vip`;
  const { serviceUrl } = await getFreeChannelLinks(telegram).catch(() => ({}));
  return { botUrl, serviceUrl: serviceUrl || null };
};

/**
 * បង្កើត Text Link HTML សម្រាប់ Caption ក្នុង Channel FREE (រក្សាប៊ូតុង Leave a comment ឱ្យបង្ហាញ)
 */
export const buildFreeChannelCaptionLinks = async (telegram = bot.telegram) => {
  try {
    const { botUrl, serviceUrl } = await resolveFreeActionUrls(telegram);
    const receiptPart = serviceUrl ? `  |  <a href="${escapeHtml(serviceUrl)}">🧾 មើលវិក្កយបត្រ</a>` : '';
    return `\n\n👉 <a href="${escapeHtml(botUrl)}">🤖 បើក Bot / ទិញ VIP</a>${receiptPart}`;
  } catch {
    return '';
  }
};

/**
 * បង្កើត Inline Buttons (បើក Bot ទិញ VIP + មើលវិក្កយបត្រ) សម្រាប់ EP Comments ក្នុង Group FREE
 */
export const buildFreeChannelActionKeyboard = async (telegram = bot.telegram) => {
  try {
    const { botUrl, serviceUrl } = await resolveFreeActionUrls(telegram);
    const row = [Markup.button.url('🤖 បើក Bot / ទិញ VIP', botUrl)];
    if (serviceUrl) {
      row.push(Markup.button.url('🧾 មើលវិក្កយបត្រ', serviceUrl));
    }
    return Markup.inlineKeyboard([row]);
  } catch {
    return null;
  }
};

/**
 * Post Video Title, Thumbnail និង Description ទៅ Channel ឬ Chat (គាំទ្រ Document និង Photo)
 */
export const postVideoToFreeChannel = async (
  { videoTitle, videoThumbnail, description, sendAs = 'DOCUMENT', replyMarkup = null, captionSuffix = '' },
  telegram = bot.telegram,
  channelId = activeFreeChannelId
) => {
  if (!channelId) {
    logger.warn('⚠️ មិនទាន់បានកំណត់ FREE_CHANNEL_ID — រំលងការបង្ហោះ Video');
    return { success: false, error: 'Free Channel ID not configured' };
  }

  const caption = `${buildVideoCaption(videoTitle, description)}${captionSuffix || ''}`;
  const { mediaInput, isDataUrl } = parseMediaInput(videoThumbnail);
  const normalizedSendAs = String(sendAs || 'DOCUMENT').toUpperCase() === 'PHOTO' ? 'PHOTO' : 'DOCUMENT';
  const extraMarkup = replyMarkup && typeof replyMarkup === 'object' ? replyMarkup : {};
  const protectContent = isContentProtectionEnabled();

  try {
    if (normalizedSendAs === 'DOCUMENT') {
      const sent = await telegram.sendDocument(channelId, mediaInput, {
        caption,
        parse_mode: 'HTML',
        protect_content: protectContent,
        ...extraMarkup,
      });
      return { success: true, method: 'document', messageId: sent?.message_id ?? null };
    }

    const sent = await telegram.sendPhoto(channelId, mediaInput, {
      caption,
      parse_mode: 'HTML',
      protect_content: protectContent,
      ...extraMarkup,
    });
    return { success: true, method: 'photo', messageId: sent?.message_id ?? null };
  } catch (mediaError) {
    logger.warn({ normalizedSendAs, channelId, mediaError_message: mediaError.message }, '⚠️ មិនអាចផ្ញើ {normalizedSendAs} ទៅ {channelId}, សាកល្បង text:');
    try {
      const fallbackText = isDataUrl
        ? caption
        : `${caption}\n\n🖼️ <a href="${escapeHtml(videoThumbnail)}">មើលរូបភាព Thumbnail</a>`;
      const sent = await telegram.sendMessage(channelId, fallbackText, {
        parse_mode: 'HTML',
        protect_content: protectContent,
        ...extraMarkup,
      });
      return { success: true, method: 'message', messageId: sent?.message_id ?? null };
    } catch (msgError) {
      logger.warn({ channelId, msgError_message: msgError.message }, '⚠️ មិនអាចផ្ញើសារទៅ {channelId}:');
      return { success: false, error: msgError.message };
    }
  }
};

/**
 * ពិនិត្យស្ថានភាព Channel ទាំងអស់ក្នុង Database ដោយស្វ័យប្រវត្តិ (LIVE ឬ BANNED)
 */
export const checkAllChannelsHealth = async (telegram = bot.telegram) => {
  let checkedCount = 0;
  let liveCount = 0;
  let bannedCount = 0;

  try {
    const channels = await prisma.channel.findMany();
    for (const ch of channels) {
      checkedCount += 1;
      let nextStatus = 'LIVE';
      let detectedDiscussionId = ch.discussionChatId || null;
      try {
        const chatInfo = await telegram.getChat(ch.channelId);
        if (chatInfo?.linked_chat_id) {
          detectedDiscussionId = String(chatInfo.linked_chat_id);
          if (ch.role !== 'STORAGE') {
            await applyCommentOnlyGroupPermissions(detectedDiscussionId, telegram);
          }
        }
        setChannelDiscussionId(ch.channelId, detectedDiscussionId);
        liveCount += 1;
      } catch {
        setChannelDiscussionId(ch.channelId, null);
        nextStatus = 'BANNED';
        bannedCount += 1;
      }

      const nextIsActive = nextStatus === 'LIVE';
      if (
        ch.status !== nextStatus ||
        ch.isActive !== nextIsActive ||
        (detectedDiscussionId && detectedDiscussionId !== ch.discussionChatId)
      ) {
        await prisma.channel.update({
          where: { id: ch.id },
          data: {
            status: nextStatus,
            isActive: nextIsActive,
            ...(detectedDiscussionId ? { discussionChatId: detectedDiscussionId } : {}),
          },
        });
      }
    }
  } catch (err) {
    logger.warn({ error: err.message }, '⚠️ Error checking channels health:');
  }

  return { checkedCount, liveCount, bannedCount };
};

/**
 * បង្ហោះ Video Thumbnail & Caption ទៅកាន់គោលដៅដែលបានជ្រើស (Bot, Free, VIP, Backup)
 * ដោយមិនបង្ហោះទៅកាន់ Service Channel ឡើយ។
 */
const persistSentPostsMergingLinks = async (thumbnailId, sendAs, sentPosts) => {
  if (!thumbnailId || !prisma.videoThumbnail?.update) return;
  try {
    let mergedPosts = sentPosts;
    if (prisma.videoThumbnail?.findUnique) {
      const existing = await prisma.videoThumbnail
        .findUnique({
          where: { id: Number(thumbnailId) },
          select: { sentPosts: true },
        })
        .catch(() => null);
      const existingPosts = Array.isArray(existing?.sentPosts) ? existing.sentPosts : [];
      if (existingPosts.length > 0) {
        mergedPosts = sentPosts.map((p) => {
          const prev = existingPosts.find(
            (e) =>
              String(e.chatId) === String(p.chatId) &&
              Number(e.messageId) === Number(p.messageId)
          );
          if (prev?.discussionChatId && prev?.discussionMessageId) {
            return {
              ...p,
              discussionChatId: prev.discussionChatId,
              discussionMessageId: prev.discussionMessageId,
            };
          }
          return p;
        });
      }
    }

    await prisma.videoThumbnail.update({
      where: { id: Number(thumbnailId) },
      data: { sendAs, sentPosts: mergedPosts },
    });
  } catch {
    // ignore
  }
};

export const postVideoToTargets = async (
  {
    thumbnailId = null,
    videoTitle,
    videoThumbnail,
    description,
    sendAs = 'DOCUMENT',
    targets = { bot: true, free: true, vip: true, backup: true },
  },
  telegram = bot.telegram
) => {
  const selectedRoles = [];
  if (targets?.free) selectedRoles.push('FREE');
  if (targets?.vip) selectedRoles.push('VIP');
  if (targets?.backup) selectedRoles.push('BACKUP');
  if (targets?.storage) selectedRoles.push('STORAGE');

  const postedChannels = [];
  const failedChannels = [];
  const sentPosts = [];

  if (selectedRoles.length > 0) {
    let channelRows;
    try {
      channelRows = await prisma.channel.findMany({
        where: {
          status: 'LIVE',
          isActive: true,
          role: { in: selectedRoles },
        },
      });
    } catch {
      channelRows = [];
    }

    // Fallback to active in-memory channel IDs if DB has no matching rows
    const targetList = [];
    const seenIds = new Set();

    for (const ch of channelRows) {
      if (ch.role === 'SERVICE') continue;
      if (!seenIds.has(ch.channelId)) {
        seenIds.add(ch.channelId);
        targetList.push({ name: ch.name, role: ch.role, channelId: ch.channelId });
      }
    }

    const fallbackTargets = [
      { flag: targets?.free, role: 'FREE', name: 'NIKA Free', id: activeFreeChannelId },
      { flag: targets?.vip, role: 'VIP', name: 'NIKA VIP', id: activeChannelId },
      { flag: targets?.backup, role: 'BACKUP', name: 'NIKA Backup', id: activeBackupChannelId },
      { flag: targets?.storage, role: 'STORAGE', name: 'NIKA Storage', id: activeStorageChannelId },
    ];
    for (const fb of fallbackTargets) {
      if (fb.flag && !channelRows.some((c) => c.role === fb.role) && fb.id && !seenIds.has(fb.id)) {
        seenIds.add(fb.id);
        targetList.push({ name: fb.name, role: fb.role, channelId: fb.id });
      }
    }

    const sharedCaptionSuffix = await buildFreeChannelCaptionLinks(telegram);

    for (const target of targetList) {
      const res = await postVideoToFreeChannel(
        { videoTitle, videoThumbnail, description, sendAs, captionSuffix: sharedCaptionSuffix },
        telegram,
        target.channelId
      );
      if (res.success) {
        postedChannels.push(target.role);
        if (res.messageId) {
          sentPosts.push({
            chatId: String(target.channelId),
            messageId: res.messageId,
            method: res.method,
            targetType: 'channel',
            role: target.role,
          });
          // រក្សាទុក sentPosts ភ្លាមៗបន្ទាប់ពី Channel នីមួយៗ (រក្សាទុក discussionChatId ដែលបានភ្ជាប់រួច)
          await persistSentPostsMergingLinks(thumbnailId, sendAs, sentPosts);
        }
      } else {
        failedChannels.push(target.role);
      }
    }
  }

  let botSentCount = 0;
  let botFailedCount = 0;

  if (targets?.bot) {
    let botUsers;
    try {
      botUsers = await prisma.user.findMany({ where: { isBanned: false } });
    } catch {
      botUsers = [];
    }

    const botCaptionSuffix = await buildFreeChannelCaptionLinks(telegram);

    for (const user of botUsers) {
      if (!user.telegramId) continue;
      const res = await postVideoToFreeChannel(
        { videoTitle, videoThumbnail, description, sendAs, captionSuffix: botCaptionSuffix },
        telegram,
        user.telegramId
      );
      if (res.success) {
        botSentCount += 1;
        if (res.messageId) {
          sentPosts.push({
            chatId: String(user.telegramId),
            messageId: res.messageId,
            method: res.method,
            targetType: 'bot',
          });
        }
      } else {
        botFailedCount += 1;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  if (sentPosts.length > 0) {
    await persistSentPostsMergingLinks(thumbnailId, sendAs, sentPosts);
  }

  return {
    postedChannels,
    failedChannels,
    botSentCount,
    botFailedCount,
    sentPosts,
  };
};

/**
 * កែប្រែ Post លើ Telegram ទាំងអស់នៅពេល Admin Edit Video
 */
export const updateTelegramVideoPosts = async (
  { sentPosts = [], videoTitle, videoThumbnail, description, mediaChanged = false },
  telegram = bot.telegram
) => {
  if (!Array.isArray(sentPosts) || sentPosts.length === 0) {
    return { updatedCount: 0, failedCount: 0 };
  }

  const captionSuffix = await buildFreeChannelCaptionLinks(telegram);
  const caption = `${buildVideoCaption(videoTitle, description)}${captionSuffix}`;
  const { mediaInput, isDataUrl } = parseMediaInput(videoThumbnail);
  let updatedCount = 0;
  let failedCount = 0;

  for (const post of sentPosts) {
    if (!post?.chatId || !post?.messageId) continue;
    try {
      if (post.method === 'message') {
        const text = isDataUrl
          ? caption
          : `${caption}\n\n🖼️ <a href="${escapeHtml(videoThumbnail)}">មើលរូបភាព Thumbnail</a>`;
        await telegram.editMessageText(post.chatId, post.messageId, undefined, text, {
          parse_mode: 'HTML',
        });
      } else if (mediaChanged) {
        const mediaType = post.method === 'photo' ? 'photo' : 'document';
        await telegram.editMessageMedia(post.chatId, post.messageId, undefined, {
          type: mediaType,
          media: mediaInput,
          caption,
          parse_mode: 'HTML',
        });
      } else {
        await telegram.editMessageCaption(post.chatId, post.messageId, undefined, caption, {
          parse_mode: 'HTML',
        });
      }
      updatedCount += 1;
    } catch (err) {
      logger.warn({ post_chatId: post.chatId, post_messageId: post.messageId, error: err.message }, '⚠️ មិនអាចកែ Post ({post_chatId}/{post_messageId}):');
      failedCount += 1;
    }
  }

  return { updatedCount, failedCount };
};

/**
 * លុប Post លើ Telegram ទាំងអស់នៅពេល Admin Delete Video
 */
export const deleteTelegramVideoPosts = async (sentPosts = [], telegram = bot.telegram) => {
  if (!Array.isArray(sentPosts) || sentPosts.length === 0) {
    return { deletedCount: 0, failedCount: 0 };
  }

  let deletedCount = 0;
  let failedCount = 0;

  for (const post of sentPosts) {
    if (!post?.chatId || !post?.messageId) continue;
    try {
      await telegram.deleteMessage(post.chatId, post.messageId);
      deletedCount += 1;
    } catch (err) {
      logger.warn({ post_chatId: post.chatId, post_messageId: post.messageId, error: err.message }, '⚠️ មិនអាចលុប Post ({post_chatId}/{post_messageId}):');
      failedCount += 1;
    }
  }

  return { deletedCount, failedCount };
};

export const VIDEO_TARGET_ROLES = ['VIP', 'FREE', 'BACKUP', 'STORAGE'];

/**
 * ទាញបញ្ជី Active LIVE Channels ដែលត្រូវបង្ហោះវីដេអូ (VIP, FREE, BACKUP, STORAGE)
 */
export const getActiveVideoTargetChannels = async () => {
  let rows;
  try {
    rows = await prisma.channel.findMany({
      where: { status: 'LIVE', isActive: true, role: { in: VIDEO_TARGET_ROLES } },
      orderBy: { id: 'asc' },
    });
  } catch {
    rows = [];
  }

  const list = [];
  const seen = new Set();
  for (const ch of rows) {
    if (!seen.has(ch.channelId)) {
      seen.add(ch.channelId);
      list.push({ id: ch.id, name: ch.name, role: ch.role, channelId: ch.channelId });
    }
  }

  if (!rows.some((r) => r.role === 'VIP') && activeChannelId && !seen.has(activeChannelId)) {
    seen.add(activeChannelId);
    list.push({ name: 'NIKA VIP', role: 'VIP', channelId: activeChannelId });
  }
  if (!rows.some((r) => r.role === 'FREE') && activeFreeChannelId && !seen.has(activeFreeChannelId)) {
    seen.add(activeFreeChannelId);
    list.push({ name: 'NIKA Free', role: 'FREE', channelId: activeFreeChannelId });
  }
  if (!rows.some((r) => r.role === 'STORAGE') && activeStorageChannelId && !seen.has(activeStorageChannelId)) {
    seen.add(activeStorageChannelId);
    list.push({ name: 'NIKA Storage', role: 'STORAGE', channelId: activeStorageChannelId });
  }

  return list;
};

/**
 * គណនាស្ថានភាព Channel Coverage សម្រាប់ Video មួយ (បានបង្ហោះប៉ុន្មាន / ខ្វះ Channel ណាខ្លះ)
 */
export const computeVideoChannelCoverage = (sentPosts = [], activeChannels = []) => {
  const posts = Array.isArray(sentPosts) ? sentPosts : [];
  const postedChatIds = new Set(
    posts.filter((p) => p?.chatId && p?.messageId).map((p) => String(p.chatId))
  );

  const posted = [];
  const missing = [];

  for (const ch of activeChannels) {
    if (!ch?.channelId || ch.role === 'SERVICE') continue;
    const item = { role: ch.role, name: ch.name, channelId: String(ch.channelId) };
    if (postedChatIds.has(String(ch.channelId))) {
      posted.push(item);
    } else {
      missing.push(item);
    }
  }

  return {
    posted,
    missing,
    postedCount: posted.length,
    totalTarget: posted.length + missing.length,
  };
};

const singleFlightLocks = new Map();
const channelSyncProgress = new Map();

export const getChannelSyncProgress = () => Array.from(channelSyncProgress.values());

const runSingleFlight = async (key, task) => {
  if (singleFlightLocks.has(key)) {
    return singleFlightLocks.get(key);
  }
  const promise = Promise.resolve().then(task);
  singleFlightLocks.set(key, promise);
  try {
    return await promise;
  } finally {
    if (singleFlightLocks.get(key) === promise) {
      singleFlightLocks.delete(key);
    }
  }
};

/**
 * បង្ហោះវីដេអូចាស់ៗដែលខ្វះទៅកាន់ Channel ថ្មី/ជាក់លាក់ ជាជំហានៗ (Step-by-Step, Resumable)
 * រក្សាទុក sentPosts ភ្លាមៗបន្ទាប់ពីវីដេអូនីមួយៗ និងបញ្ជូន EP Comments តាមលំដាប់ (សម្រាប់ 100+ Videos)
 */
export const repostMissingVideosToChannel = async (
  { channelId, role, delayMs = 350, syncEpisodes = true },
  telegram = bot.telegram
) => {
  const cleanChannelId = String(channelId || '').trim();
  const cleanRole = String(role || 'BACKUP').trim().toUpperCase();
  if (!cleanChannelId || cleanRole === 'SERVICE') {
    return { totalMissing: 0, postedCount: 0, failedCount: 0, postedEpisodes: 0 };
  }

  return runSingleFlight(`channel:${cleanChannelId}`, async () => {
    const allVideos = await prisma.videoThumbnail.findMany({
      orderBy: { createdAt: 'asc' },
      include: { episodes: { select: { id: true } } },
    });

    const missingVideos = allVideos.filter((v) => {
      const posts = Array.isArray(v.sentPosts) ? v.sentPosts : [];
      return !posts.some((p) => String(p?.chatId) === cleanChannelId && p?.messageId);
    });

    let postedCount = 0;
    let failedCount = 0;
    let processedVideos = 0;
    let postedEpisodes = 0;
    const sharedCaptionSuffix = await buildFreeChannelCaptionLinks(telegram);

    const progressRecord = {
      channelId: cleanChannelId,
      role: cleanRole,
      status: missingVideos.length === 0 ? 'COMPLETED' : 'RUNNING',
      totalVideos: missingVideos.length,
      processedVideos: 0,
      postedCount: 0,
      failedCount: 0,
      postedEpisodes: 0,
      updatedAt: new Date().toISOString(),
    };
    channelSyncProgress.set(cleanChannelId, progressRecord);

    for (const video of missingVideos) {
      try {
        const res = await withTelegramRetry(() =>
          postVideoToFreeChannel(
            {
              videoTitle: video.videoTitle,
              videoThumbnail: video.videoThumbnail,
              description: video.description,
              sendAs: video.sendAs || 'DOCUMENT',
              captionSuffix: sharedCaptionSuffix,
            },
            telegram,
            cleanChannelId
          )
        );

        if (res.success && res.messageId) {
          const existingPosts = Array.isArray(video.sentPosts) ? video.sentPosts : [];
          const updatedPosts = [
            ...existingPosts,
            {
              chatId: cleanChannelId,
              messageId: res.messageId,
              method: res.method,
              targetType: 'channel',
              role: cleanRole,
            },
          ];

          await persistSentPostsMergingLinks(
            video.id,
            video.sendAs || 'DOCUMENT',
            updatedPosts
          );
          postedCount += 1;

          // បើ Video មាន EP ហើយ Channel នេះអាចមាន Discussion → រង់ចាំ auto-forward បន្តិច រួចបញ្ជូន EP Comments តាមលំដាប់
          if (syncEpisodes && Array.isArray(video.episodes) && video.episodes.length > 0) {
            if (delayMs > 0) {
              await new Promise((r) => setTimeout(r, Math.max(delayMs, 1200)));
            }
            const { postPendingEpisodesToDiscussion } = await import('./episodeService.js');
            const epRes = await postPendingEpisodesToDiscussion(video.id, telegram, {
              delayMs,
            }).catch(() => ({ postedCount: 0 }));
            postedEpisodes += epRes?.postedCount || 0;
          }
        } else {
          failedCount += 1;
        }
      } catch (err) {
        failedCount += 1;
        logger.warn({ video_id: video.id, cleanChannelId, error: err.message }, '⚠️ Repost video #{video_id} to {cleanChannelId} failed:');
      }

      processedVideos += 1;
      channelSyncProgress.set(cleanChannelId, {
        ...progressRecord,
        processedVideos,
        postedCount,
        failedCount,
        postedEpisodes,
        status: processedVideos >= missingVideos.length ? 'COMPLETED' : 'RUNNING',
        updatedAt: new Date().toISOString(),
      });

      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    channelSyncProgress.set(cleanChannelId, {
      ...progressRecord,
      processedVideos,
      postedCount,
      failedCount,
      postedEpisodes,
      status: 'COMPLETED',
      updatedAt: new Date().toISOString(),
    });

    logger.info({ role: cleanRole, channelId: cleanChannelId, postedCount, missingCount: missingVideos.length, postedEpisodes, failedCount }, '📡 Sync Videos ទៅ Channel បានបញ្ចប់');
    return { totalMissing: missingVideos.length, postedCount, failedCount, postedEpisodes };
  });
};

const isDeletedMessageError = (err) =>
  /message to react not found|MESSAGE_ID_INVALID|message not found/i.test(String(err?.message || ''));

/**
 * ពិនិត្យសារ Channel ក្នុង Telegram ហើយដកសារដែលត្រូវបានលុបចេញពី sentPosts (និងសម្អាត postedComments)
 */
export const verifyAndCleanSentPosts = async (videoId, telegram = bot.telegram) => {
  const video = await prisma.videoThumbnail.findUnique({
    where: { id: Number(videoId) },
    include: { episodes: true },
  });
  if (!video || typeof telegram?.callApi !== 'function') {
    return { removedCount: 0, sentPosts: video?.sentPosts || [] };
  }

  const posts = Array.isArray(video.sentPosts) ? video.sentPosts : [];
  const keptPosts = [];
  const removedChatIds = new Set();
  const removedRoles = new Set();

  for (const post of posts) {
    if (post?.targetType !== 'channel' || !post?.chatId || !post?.messageId) {
      keptPosts.push(post);
      continue;
    }

    let exists = true;
    try {
      await telegram.callApi('setMessageReaction', {
        chat_id: post.chatId,
        message_id: Number(post.messageId),
        reaction: [],
      });
    } catch (err) {
      if (isDeletedMessageError(err)) {
        exists = false;
      }
    }

    if (exists) {
      keptPosts.push(post);
    } else {
      removedChatIds.add(String(post.chatId));
      if (post.role) removedRoles.add(String(post.role).toUpperCase());
    }
  }

  if (removedChatIds.size === 0) {
    return { removedCount: 0, sentPosts: posts };
  }

  await prisma.videoThumbnail.update({
    where: { id: video.id },
    data: { sentPosts: keptPosts },
  });

  if (Array.isArray(video.episodes) && prisma.videoEpisode?.update) {
    const clearStorage = removedRoles.has('STORAGE');
    const clearBackup = removedRoles.has('BACKUP');
    for (const ep of video.episodes) {
      const comments = Array.isArray(ep.postedComments) ? ep.postedComments : [];
      const nextComments = comments.filter((c) => !removedChatIds.has(String(c.channelId)));
      if (nextComments.length !== comments.length || clearStorage || clearBackup) {
        const updateData = { postedComments: nextComments };
        if (clearStorage) {
          updateData.storageChannelId = null;
          updateData.storageMessageId = null;
        }
        if (clearBackup) {
          updateData.backupChannelId = null;
          updateData.backupMessageId = null;
        }
        await prisma.videoEpisode
          .update({
            where: { id: ep.id },
            data: updateData,
          })
          .catch(() => {});
      }
    }
  }

  return { removedCount: removedChatIds.size, sentPosts: keptPosts };
};

/**
 * បង្ហោះ Video ១ ទៅកាន់ Active LIVE Channels ដែលមិនទាន់បានបង្ហោះ
 */
export const repostVideoToMissingChannels = async (
  videoId,
  telegram = bot.telegram,
  { delayMs = 200, verify = true } = {}
) => {
  return runSingleFlight(`video:${Number(videoId)}`, async () => {
    let removedCount = 0;
    if (verify && typeof telegram?.callApi === 'function') {
      const verifyRes = await verifyAndCleanSentPosts(videoId, telegram).catch(() => ({
        removedCount: 0,
      }));
      removedCount = verifyRes.removedCount || 0;
    }

    const video = await prisma.videoThumbnail.findUnique({ where: { id: Number(videoId) } });
    if (!video) {
      const err = new Error('រកមិនឃើញ Video នេះទេ');
      err.statusCode = 404;
      throw err;
    }

    const activeChannels = await getActiveVideoTargetChannels();
    const coverage = computeVideoChannelCoverage(video.sentPosts, activeChannels);
    if (coverage.missing.length === 0) {
      return { postedCount: 0, failedCount: 0, missingRemaining: 0, removedCount };
    }

    let updatedPosts = Array.isArray(video.sentPosts) ? [...video.sentPosts] : [];
    let postedCount = 0;
    let failedCount = 0;
    const sharedCaptionSuffix = await buildFreeChannelCaptionLinks(telegram);

    for (const ch of coverage.missing) {
      try {
        const res = await withTelegramRetry(() =>
          postVideoToFreeChannel(
            {
              videoTitle: video.videoTitle,
              videoThumbnail: video.videoThumbnail,
              description: video.description,
              sendAs: video.sendAs || 'DOCUMENT',
              captionSuffix: sharedCaptionSuffix,
            },
            telegram,
            ch.channelId
          )
        );

        if (res.success && res.messageId) {
          updatedPosts.push({
            chatId: ch.channelId,
            messageId: res.messageId,
            method: res.method,
            targetType: 'channel',
            role: ch.role,
          });
          await persistSentPostsMergingLinks(
            video.id,
            video.sendAs || 'DOCUMENT',
            updatedPosts
          );
          postedCount += 1;
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }

      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    return {
      postedCount,
      failedCount,
      missingRemaining: Math.max(0, coverage.missing.length - postedCount),
      removedCount,
    };
  });
};
