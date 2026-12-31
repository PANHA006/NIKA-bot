/**
 * Channel recovery, health checks, invite links, and subscriber migration.
 *
 * បំបែកចេញពី `channelService.js` ដើម្បីឱ្យ module នីមួយៗមានទំហំតូច និងងាយថែទាំ។
 */
import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { BASE_PRICES, formatUsdShort } from '../config/pricing.js';
import { prisma } from '../database/prisma.js';
import { logger } from '../utils/logger.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { applyCommentOnlyGroupPermissions } from '../utils/groupModeration.js';
import {
  getActiveChannelId,
  getActiveFreeChannelId,
  getActiveServiceChannelId,
  getActiveStorageChannelId,
  getPublicInviteLinkCache,
  setActiveChannelByRole,
  setActiveChannelId,
  setChannelDiscussionId,
} from './channelState.js';

/**
 * Seed default channels from .env into the channels table if empty.
 */
export const seedDefaultChannelsIfEmpty = async () => {
  try {
    const count = await prisma.channel.count();
    if (count > 0) {
      if (getActiveStorageChannelId()) {
        const storageCount = await prisma.channel.count({ where: { role: 'STORAGE' } });
        if (storageCount === 0) {
          await prisma.channel.upsert({
            where: { channelId: getActiveStorageChannelId() },
            update: {},
            create: {
              name: 'NIKA Video Storage',
              channelId: getActiveStorageChannelId(),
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
    if (getActiveChannelId()) {
      defaults.push({
        name: 'NIKA VIP Channel',
        channelId: getActiveChannelId(),
        role: 'VIP',
        status: 'LIVE',
        isActive: true,
        description: 'Channel សម្រាប់សមាជិក VIP ($1/mo, $5/Lifetime)',
      });
    }
    if (getActiveServiceChannelId()) {
      defaults.push({
        name: 'NIKA Service Receipt',
        channelId: getActiveServiceChannelId(),
        role: 'SERVICE',
        status: 'LIVE',
        isActive: true,
        description: 'Channel សម្រាប់ផ្ញើវិក្កយបត្របង់ប្រាក់ (NIKA Service)',
      });
    }
    if (getActiveFreeChannelId()) {
      defaults.push({
        name: 'NIKA Free Video',
        channelId: getActiveFreeChannelId(),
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

    if (getActiveStorageChannelId()) {
      defaults.push({
        name: 'NIKA Video Storage',
        channelId: getActiveStorageChannelId(),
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
    logger.warn({ error: err.message }, 'Could not seed default channels:');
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
      setActiveChannelByRole(ch.role, ch.channelId);
      if (ch.discussionChatId) {
        setChannelDiscussionId(ch.channelId, ch.discussionChatId);
      }
    }
  } catch (err) {
    logger.warn({ error: err.message }, 'Could not load active channels from DB:');
  }
};

/**
 * បង្កើត Join-Request Invite Link សម្រាប់ Channel (creates_join_request: true)
 * ការពារ "This invite link has expired." ពេល User ចុចចូល ២ ដង ឬមាន User ច្រើនព្រមគ្នា
 * @param {object} params - { channelId, telegramId, name, expireHours }
 * @returns {Promise<{ success: boolean, inviteLink: string, reused?: boolean, alreadyMember?: boolean, error?: string }>}
 */
export const createOneTimeInviteLink = async ({
  channelId = getActiveChannelId(),
  telegramId,
  name = 'VIP Member',
  expireHours = 24,
}) => {
  if (!channelId) {
    logger.warn('VIP CHANNEL_ID is not configured — cannot create invite link');
    return {
      success: false,
      inviteLink: null,
      error: 'VIP Channel ID not configured',
    };
  }

  const targetChannelId = String(channelId);
  const targetUserId = telegramId !== undefined && telegramId !== null ? String(telegramId) : '';
  const numericUserId = Number(telegramId);

  try {
    let alreadyMember = false;
    if (Number.isFinite(numericUserId) && typeof bot?.telegram?.getChatMember === 'function') {
      try {
        const member = await bot.telegram.getChatMember(targetChannelId, numericUserId);
        const memberStatus = member?.status;
        if (memberStatus === 'member' || memberStatus === 'administrator' || memberStatus === 'creator') {
          alreadyMember = true;
        } else if (
          memberStatus === 'kicked' &&
          typeof bot?.telegram?.unbanChatMember === 'function'
        ) {
          await bot.telegram
            .unbanChatMember(targetChannelId, numericUserId, { only_if_banned: true })
            .catch(() => {});
        }
      } catch {
        // Ignore getChatMember lookup errors and proceed to invite link creation
      }
    }

    // ការពារ Double-Click / Reuse: បើ User ទើបសុំ Link មិនទាន់ប្រើក្នុង 60 វិនាទីចុងក្រោយ ប្រើ Link ដដែលវិញ
    if (targetUserId && typeof prisma.vipInviteLink?.findFirst === 'function') {
      const recentCutoff = new Date(Date.now() - 60 * 1000);
      const existing = await prisma.vipInviteLink
        .findFirst({
          where: {
            telegramId: targetUserId,
            channelId: targetChannelId,
            used: false,
            expiresAt: { gt: new Date() },
            createdAt: { gt: recentCutoff },
          },
          orderBy: { createdAt: 'desc' },
        })
        .catch(() => null);

      if (existing?.inviteLink) {
        return {
          success: true,
          inviteLink: existing.inviteLink,
          reused: true,
          alreadyMember,
        };
      }
    }

    const expireTimestamp = Math.floor(Date.now() / 1000) + expireHours * 3600;
    const expiresAt = new Date(expireTimestamp * 1000);

    const invite = await bot.telegram.createChatInviteLink(targetChannelId, {
      name: targetUserId ? `vip_${targetUserId}` : `${name}`,
      creates_join_request: true,
      expire_date: expireTimestamp,
    });

    if (targetUserId && invite?.invite_link && typeof prisma.vipInviteLink?.create === 'function') {
      await prisma.vipInviteLink
        .create({
          data: {
            inviteLink: invite.invite_link,
            channelId: targetChannelId,
            telegramId: targetUserId,
            expiresAt,
          },
        })
        .catch((err) => logger.warn({ error: err.message }, 'Could not persist VipInviteLink:'));
    }

    logger.info({ telegramId, inviteLink: invite.invite_link }, 'Created join-request invite link');
    return { success: true, inviteLink: invite.invite_link, alreadyMember };
  } catch (error) {
    logger.error({ channelId: targetChannelId, error: error.message }, 'Failed to create invite link for channel {channelId}:');
    return {
      success: false,
      inviteLink: null,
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
export const sendInviteLinkToUser = async (
  telegramId,
  planType,
  orderId = null,
  { sendDm = true } = {}
) => {
  try {
    const planText =
      planType === 'LIFETIME'
        ? `👑 VIP Lifetime (${formatUsdShort(BASE_PRICES.LIFETIME)} - មួយជីវិត)`
        : planType === 'TRIAL'
          ? '🎁 VIP Free Trial (១ ថ្ងៃ / ២៤ ម៉ោង)'
          : `🌟 VIP Monthly (${formatUsdShort(BASE_PRICES.MONTHLY)} - ៣០ ថ្ងៃ)`;

    // បង្កើត One-Time Link
    const linkResult = await createOneTimeInviteLink({
      telegramId,
      name: `User ${telegramId}`,
      expireHours: 24,
    });

    const inviteLink = linkResult.inviteLink;
    if (!linkResult.success || !inviteLink) {
      return { success: false, error: linkResult.error || 'Failed to create invite link' };
    }

    if (orderId) {
      await prisma.payment.updateMany({
        where: { orderId },
        data: { inviteLink, channelId: getActiveChannelId() },
      }).catch((e) => logger.warn({ e_message: e.message }, 'Could not update payment invite link:'));
    }

    if (!sendDm) {
      return { success: true, inviteLink };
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
      link_preview_options: { is_disabled: true },
      ...keyboard,
    });

    return { success: true, inviteLink };
  } catch (error) {
    logger.error({ telegramId, error: error.message }, 'Failed to send invite message to user {telegramId}:');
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

  const PLAN_PRIORITY = { LIFETIME: 3, MONTHLY: 2, TRIAL: 1 };
  const uniqueSubsByUser = new Map();
  for (const sub of activeSubscriptions) {
    const tid = sub.user?.telegramId ? String(sub.user.telegramId) : '';
    if (!tid) continue;
    const existing = uniqueSubsByUser.get(tid);
    if (
      !existing ||
      (PLAN_PRIORITY[sub.planType] || 0) > (PLAN_PRIORITY[existing.planType] || 0)
    ) {
      uniqueSubsByUser.set(tid, sub);
    }
  }
  const deduplicatedSubs = Array.from(uniqueSubsByUser.values());

  logger.info({ memberCount: deduplicatedSubs.length }, 'Migrating VIP members to new channel...');

  let sentCount = 0;
  let failedCount = 0;

  for (const sub of deduplicatedSubs) {
    const user = sub.user;

    try {
      const linkResult = await withTelegramRetry(async () => {
        const res = await createOneTimeInviteLink({
          channelId: newChannelId,
          telegramId: user.telegramId,
          name: user.name || 'VIP Member',
          expireHours: 48,
        });
        if (!res.success || !res.inviteLink) {
          throw new Error(res.error || 'Failed to create migration invite link');
        }
        return res;
      });

      const safeUserName = String(user.name || 'សមាជិក')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

      const message =
        `📢 <b>សេចក្តីជូនដំណឹងសំខាន់អំពីការប្ដូរ Channel ថ្មី! 🎁</b>\n\n` +
        `សួស្ដី ${safeUserName}! ដោយសារ Channel ចាស់ជួបបញ្ហាបច្ចេកទេស ក្រុមការងារយើងបានបង្កើត Channel VIP ថ្មី។\n\n` +
        `<blockquote>` +
        `🌟 <b>ស្ថានភាព:</b> សមាជិក VIP សកម្ម (${sub.planType})\n` +
        `💎 <b>សិទ្ធិពិសេស:</b> មិនចាំបាច់បង់ប្រាក់ម្ដងទៀតឡើយ!\n` +
        `⚡ <b>Channel ថ្មី:</b> ដំណើរការពេញលេញ` +
        `</blockquote>\n\n` +
        `👉 <b>សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួម Channel ថ្មី៖</b>`;

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url('🚀 ចូលរួម Channel ថ្មី', linkResult.inviteLink)],
      ]);

      await withTelegramRetry(() =>
        bot.telegram.sendMessage(user.telegramId, message, {
          parse_mode: 'HTML',
          ...keyboard,
        })
      );

      sentCount++;
      await new Promise((r) => setTimeout(r, 100));
    } catch (err) {
      logger.warn({ user_telegramId: user.telegramId, error: err.message }, 'Could not send migration message to user {user_telegramId}:');
      failedCount++;
    }
  }

  return {
    totalActive: deduplicatedSubs.length,
    sentCount,
    failedCount,
  };
};

/**
 * Recover / failover any channel role (VIP, SERVICE, FREE) to a new or Backup channel ID.
 */
export const recoverChannelByRole = async ({ targetRole = 'VIP', newChannelId, asyncMigration = false }) => {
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

  let linkedDiscussionId = null;
  try {
    const chatInfo = await withTelegramRetry(() => bot.telegram.getChat(cleanId));
    if (chatInfo?.linked_chat_id) {
      linkedDiscussionId = String(chatInfo.linked_chat_id);
      setChannelDiscussionId(cleanId, linkedDiscussionId);
    }
  } catch (err) {
    logger.warn({ channelId: cleanId, error: err.message }, 'Could not auto-detect linked discussion chat on recovery:');
  }

  // Activate or create the replacement channel
  const existing = await prisma.channel.findUnique({ where: { channelId: cleanId } });
  if (existing) {
    await prisma.channel.update({
      where: { channelId: cleanId },
      data: {
        role,
        status: 'LIVE',
        isActive: true,
        ...(linkedDiscussionId ? { discussionChatId: linkedDiscussionId } : {}),
      },
    });
  } else {
    await prisma.channel.create({
      data: {
        name: `NIKA ${role} (Recovered)`,
        channelId: cleanId,
        role,
        status: 'LIVE',
        isActive: true,
        ...(linkedDiscussionId ? { discussionChatId: linkedDiscussionId } : {}),
        description: `Recovered ${role} Channel`,
      },
    });
  }

  if (role === 'VIP') {
    if (asyncMigration) {
      setActiveChannelId(cleanId);
      return { role, newChannelId: cleanId, migrationQueued: true, totalActive: 0, sentCount: 0, failedCount: 0 };
    }
    const migration = await migrateSubscribersToNewChannel(cleanId);
    return { role, newChannelId: cleanId, ...migration };
  }

  setActiveChannelByRole(role, cleanId);
  if (role === 'SERVICE' || role === 'FREE') {
    getPublicInviteLinkCache().clear();
  }

  return { role, newChannelId: cleanId, totalActive: 0, sentCount: 0, failedCount: 0 };
};

/**
 * ទាញយក Invite Link សម្រាប់ Channel ឥតគិតថ្លៃ (ប្រើ cache ដើម្បីកុំឱ្យយឺត)
 */
export const getPublicChannelLink = async (channelId, telegram = bot.telegram) => {
  if (!channelId) return null;
  if (getPublicInviteLinkCache().has(channelId)) {
    return getPublicInviteLinkCache().get(channelId);
  }

  try {
    if (typeof telegram?.getChat === 'function') {
      const chat = await telegram.getChat(channelId).catch(() => null);
      if (chat?.username) {
        const publicUrl = `https://t.me/${chat.username}`;
        getPublicInviteLinkCache().set(channelId, publicUrl);
        return publicUrl;
      }
      if (chat?.invite_link) {
        getPublicInviteLinkCache().set(channelId, chat.invite_link);
        return chat.invite_link;
      }
    }

    const inviteLink = await telegram.exportChatInviteLink(channelId);
    if (inviteLink) {
      getPublicInviteLinkCache().set(channelId, inviteLink);
      return inviteLink;
    }
  } catch (err) {
    logger.warn({ channelId, error: err.message }, 'Could not export invite link for channel {channelId}:');
  }

  return `https://t.me/c/${String(channelId).replace('-100', '')}`;
};

/**
 * ទាញយក Link សម្រាប់ Channel ឥតគិតថ្លៃទាំង ២ (NIKA sevice & NIKA free)
 */
export const getFreeChannelLinks = async (telegram = bot.telegram) => {
  const [serviceUrl, freeUrl] = await Promise.all([
    getPublicChannelLink(getActiveServiceChannelId(), telegram),
    getPublicChannelLink(getActiveFreeChannelId(), telegram),
  ]);

  return { serviceUrl, freeUrl };
};

/**
 * ពិនិត្យស្ថានភាព Channel ទាំងអស់ក្នុង Database ដោយស្វ័យប្រវត្តិ (LIVE ឬ BANNED)
 */
export const checkAllChannelsHealth = async (telegram = bot.telegram) => {
  let checkedCount = 0;
  let liveCount = 0;
  let bannedCount = 0;

  try {
    const channels = await prisma.channel.findMany({ where: { isActive: true } });
    let stateChanged = false;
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
        stateChanged = true;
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
    if (stateChanged) {
      getPublicInviteLinkCache().clear();
      await loadActiveChannelsFromDb().catch(() => {});
    }
  } catch (err) {
    logger.warn({ error: err.message }, 'Error checking channels health:');
  }

  return { checkedCount, liveCount, bannedCount };
};
