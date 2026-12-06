import { prisma } from '../database/prisma.js';
import { BASE_PRICES } from '../config/pricing.js';
import { logger } from '../utils/logger.js';

export const pickBestPlanOffer = ({ promotions = [], planKey, basePrice, isFirstTimeBuyer }) => {
  const priceField = planKey === 'LIFETIME' ? 'lifetimePrice' : 'monthlyPrice';
  let bestPrice = basePrice;
  let bestPromotion = null;

  for (const promo of promotions) {
    if (promo.audience === 'FIRST_TIME_ONLY' && !isFirstTimeBuyer) continue;
    const raw = promo[priceField];
    if (raw === null || raw === undefined) continue;
    const candidate = Number(raw);
    if (!Number.isFinite(candidate) || candidate <= 0) continue;

    if (candidate < bestPrice) {
      bestPrice = candidate;
      bestPromotion = {
        id: promo.id,
        name: promo.name,
        audience: promo.audience,
        endAt: promo.endAt || null,
      };
    }
  }

  return {
    basePrice,
    effectivePrice: Number(bestPrice.toFixed(2)),
    hasDiscount: bestPrice < basePrice,
    promotion: bestPromotion,
  };
};

export const getEffectivePricingForUser = async (
  telegramId,
  { now = new Date(), db = prisma } = {}
) => {
  const fallback = {
    isFirstTimeBuyer: true,
    monthly: {
      basePrice: BASE_PRICES.MONTHLY,
      effectivePrice: BASE_PRICES.MONTHLY,
      hasDiscount: false,
      promotion: null,
    },
    lifetime: {
      basePrice: BASE_PRICES.LIFETIME,
      effectivePrice: BASE_PRICES.LIFETIME,
      hasDiscount: false,
      promotion: null,
    },
  };

  try {
    let isFirstTimeBuyer = true;
    if (telegramId && typeof db.payment?.count === 'function') {
      const paidCount = await db.payment.count({
        where: {
          status: 'SUCCESS',
          user: { telegramId: String(telegramId) },
        },
      });
      isFirstTimeBuyer = paidCount === 0;
    }

    if (typeof db.promotion?.findMany !== 'function') {
      return { ...fallback, isFirstTimeBuyer };
    }

    const activePromotions = await db.promotion.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ startAt: null }, { startAt: { lte: now } }] },
          { OR: [{ endAt: null }, { endAt: { gte: now } }] },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      isFirstTimeBuyer,
      monthly: pickBestPlanOffer({
        promotions: activePromotions,
        planKey: 'MONTHLY',
        basePrice: BASE_PRICES.MONTHLY,
        isFirstTimeBuyer,
      }),
      lifetime: pickBestPlanOffer({
        promotions: activePromotions,
        planKey: 'LIFETIME',
        basePrice: BASE_PRICES.LIFETIME,
        isFirstTimeBuyer,
      }),
    };
  } catch (error) {
    logger.warn({ error: error.message }, 'Failed to resolve promotions, using base pricing:');
    return fallback;
  }
};
