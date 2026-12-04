import { prisma } from '../database/prisma.js';
import { createTtlCache } from '../infrastructure/cache/inMemoryTtlCache.js';

const DEFAULT_BAN_CACHE_TTL_MS = 30_000;
const bannedCache = createTtlCache({ defaultTtlMs: DEFAULT_BAN_CACHE_TTL_MS });

/**
 * លុប cache ស្ថានភាព Ban (ហៅពេល Admin កែប្រែ isBanned ឬក្នុង test)
 */
export const clearBannedUserCache = (telegramId = null) => {
  if (telegramId) {
    bannedCache.delete(telegramId);
  } else {
    bannedCache.clear();
  }
};

/**
 * ទប់ស្កាត់ User ដែលត្រូវបាន Ban (isBanned = true) មិនឱ្យប្រើប្រាស់ Bot ក្នុង Private Chat
 */
export const createBannedUserMiddleware = ({ db = prisma, ttlMs = DEFAULT_BAN_CACHE_TTL_MS } = {}) => {
  return async (ctx, next) => {
    if (ctx.chat?.type !== 'private' || !ctx.from?.id) {
      return next();
    }

    const tgId = String(ctx.from.id);
    let isBanned = ttlMs > 0 ? bannedCache.get(tgId) : undefined;

    if (isBanned === undefined) {
      try {
        const user = await db.user.findUnique({
          where: { telegramId: tgId },
          select: { isBanned: true },
        });
        isBanned = Boolean(user?.isBanned);
        if (ttlMs > 0) {
          bannedCache.set(tgId, isBanned, ttlMs);
        }
      } catch {
        // Fail-open on transient DB lookup errors so normal users aren't blocked
        isBanned = false;
      }
    }

    if (isBanned) {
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

    return next();
  };
};

export const bannedUserMiddleware = createBannedUserMiddleware();
