import {
  checkUserActiveSubscription,
  getActiveVipChatIds,
  removeUserFromVipChats,
} from '../services/paymentService.js';
import { logger } from '../utils/logger.js';

const JOINED_STATUSES = new Set(['member', 'restricted']);

/**
 * ការពារ VIP Channel / Discussion Group ពេលមាន User ចូលថ្មីដោយគ្មានកញ្ចប់ VIP សកម្ម
 */
export const createVipChatMemberGuard = ({
  getVipChatIds = getActiveVipChatIds,
  checkSubscription = checkUserActiveSubscription,
  removeFromVip = removeUserFromVipChats,
} = {}) => {
  return async (ctx) => {
    try {
      const update = ctx.chatMember || ctx.update?.chat_member;
      if (!update) return;

      const chatId = String(update.chat?.id || '');
      const newMember = update.new_chat_member;
      const targetUser = newMember?.user;

      if (!chatId || !targetUser?.id || targetUser.is_bot) return;
      if (!JOINED_STATUSES.has(newMember?.status)) return;

      const vipChatIds = await getVipChatIds();
      const isVipChat = Array.isArray(vipChatIds)
        ? vipChatIds.includes(chatId)
        : Boolean(vipChatIds?.has?.(chatId));
      if (!isVipChat) return;

      const subStatus = await checkSubscription(targetUser.id);
      if (subStatus?.hasAccess) return;

      const { removedChats } = await removeFromVip(targetUser.id, {
        telegram: ctx.telegram,
        chatIds: new Set([chatId]),
      });

      if (removedChats > 0) {
        logger.info(
          { telegramId: targetUser.id, chatId },
          'Removed non-VIP user upon joining VIP chat'
        );
      }
    } catch (error) {
      logger.warn({ error: error.message }, 'Error in VIP chat_member guard:');
    }
  };
};
