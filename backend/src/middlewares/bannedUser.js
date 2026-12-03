import { prisma } from '../database/prisma.js';

/**
 * ទប់ស្កាត់ User ដែលត្រូវបាន Ban (isBanned = true) មិនឱ្យប្រើប្រាស់ Bot ក្នុង Private Chat
 */
export const createBannedUserMiddleware = ({ db = prisma } = {}) => {
  return async (ctx, next) => {
    if (ctx.chat?.type !== 'private' || !ctx.from?.id) {
      return next();
    }

    try {
      const user = await db.user.findUnique({
        where: { telegramId: String(ctx.from.id) },
        select: { isBanned: true },
      });

      if (user?.isBanned) {
        if (ctx.callbackQuery) {
          await ctx
            .answerCbQuery('🚫 គណនីរបស់អ្នកត្រូវបានផ្អាក (Banned)។', { show_alert: true })
            .catch(() => {});
        } else {
          await ctx
            .reply('🚫 គណនីរបស់អ្នកត្រូវបានផ្អាក (Banned) ដោយ Admin។ សូមទាក់ទង Admin ប្រសិនបើមានបញ្ហា។')
            .catch(() => {});
        }
        return;
      }
    } catch {
      // Fail-open on transient DB lookup errors so normal users aren't blocked
    }

    return next();
  };
};

export const bannedUserMiddleware = createBannedUserMiddleware();
