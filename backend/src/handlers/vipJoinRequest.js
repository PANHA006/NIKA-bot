import { prisma } from '../database/prisma.js';
import {
  checkUserActiveSubscription,
  getActiveVipChatIds,
} from '../services/paymentService.js';
import { logger } from '../utils/logger.js';

/**
 * ដោះស្រាយ Telegram `chat_join_request` សម្រាប់ VIP Channel
 * ផ្ទៀងផ្ទាត់ថា invite_link ជារបស់ user_id នេះពិតប្រាកដ និង VIP នៅសកម្ម
 * មុននឹង approveChatJoinRequest + revokeChatInviteLink
 */
export const createVipJoinRequestHandler = ({
  getVipChatIds = getActiveVipChatIds,
  checkSubscription = checkUserActiveSubscription,
  db = prisma,
} = {}) => {
  return async (ctx) => {
    try {
      const update = ctx.chatJoinRequest || ctx.update?.chat_join_request;
      if (!update) return;

      const chatId = String(update.chat?.id || '');
      const userId = String(update.from?.id || '');
      const inviteUrl = String(update.invite_link?.invite_link || '');

      if (!chatId || !userId || update.from?.is_bot) return;

      const vipChatIds = await getVipChatIds();
      const isVipChat = Array.isArray(vipChatIds)
        ? vipChatIds.includes(chatId)
        : Boolean(vipChatIds?.has?.(chatId));
      if (!isVipChat) return;

      const subStatus = await checkSubscription(userId);
      const hasVip = Boolean(subStatus?.hasAccess);

      let linkRecord = null;
      if (inviteUrl && typeof db?.vipInviteLink?.findUnique === 'function') {
        linkRecord = await db.vipInviteLink
          .findUnique({ where: { inviteLink: inviteUrl } })
          .catch(() => null);
      }

      const isOwnerMatch =
        linkRecord !== null
          ? String(linkRecord.telegramId) === userId &&
            !linkRecord.used &&
            new Date(linkRecord.expiresAt).getTime() > Date.now()
          : true;

      if (hasVip && isOwnerMatch) {
        await ctx.telegram.approveChatJoinRequest(chatId, Number(userId));

        if (inviteUrl && typeof db?.vipInviteLink?.updateMany === 'function') {
          await db.vipInviteLink
            .updateMany({
              where: { inviteLink: inviteUrl },
              data: { used: true, usedAt: new Date() },
            })
            .catch(() => {});
        }

        if (inviteUrl && typeof ctx.telegram.revokeChatInviteLink === 'function') {
          await ctx.telegram.revokeChatInviteLink(chatId, inviteUrl).catch(() => {});
        }

        logger.info({ telegramId: userId, chatId }, 'Approved VIP chat join request and locked link');
      } else {
        await ctx.telegram.declineChatJoinRequest(chatId, Number(userId)).catch(() => {});

        const reasonText = !hasVip
          ? '⚠️ កញ្ចប់ VIP របស់អ្នកមិនទាន់សកម្ម ឬផុតកំណត់ហើយ។ សូមចុច /start ដើម្បីទិញកញ្ចប់ VIP ជាមុនសិន។'
          : '⚠️ តំណភ្ជាប់នេះមិនត្រឹមត្រូវ ត្រូវបានប្រើរួច ឬជារបស់អ្នកផ្សេង! សូមចុច /start ដើម្បីទទួលតំណភ្ជាប់ផ្ទាល់ខ្លួនរបស់អ្នក។';

        await ctx.telegram
          .sendMessage(userId, reasonText, { link_preview_options: { is_disabled: true } })
          .catch(() => {});

        logger.warn(
          { telegramId: userId, chatId, hasVip, isOwnerMatch },
          'Declined invalid or shared VIP chat join request'
        );
      }
    } catch (error) {
      logger.warn({ error: error.message }, 'Error in VIP chat_join_request handler:');
    }
  };
};
