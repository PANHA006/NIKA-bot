import { Router } from 'express';
import { Markup } from 'telegraf';
import { prisma } from '../../database/prisma.js';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination.js';
import { sendServerError } from '../../utils/httpError.js';
import { clearBannedUserCache } from '../../middlewares/bannedUser.js';
import {
  checkUserActiveSubscription,
  ensureNonVipRemovedFromVipChats,
  getActiveVipChatIds,
} from '../../services/paymentService.js';
import { createOneTimeInviteLink } from '../../services/channelRecovery.js';
import { bot } from '../../config/bot.js';

export const buildAdminInvitePlainText = (inviteLink) =>
  `🎉 សូមអបអរសាទរ! គណនី VIP របស់អ្នកត្រូវបានបើកសិទ្ធិរួចរាល់ហើយ។\n\n` +
  `🔗 តំណភ្ជាប់ចូល VIP Channel (ប្រើបានតែ ១ ដងគត់):\n` +
  `${inviteLink}\n\n` +
  `⚠️ សូមប្រយ័ត្ន៖\n` +
  `• តំណភ្ជាប់នេះប្រើបានតែ ១ ដង / ១ គណនីប៉ុណ្ណោះ។\n` +
  `• មានសុពលភាព ២៤ ម៉ោង — សូមកុំចែករំលែក (Share) ទៅអ្នកដទៃ!`;

export const createUsersRouter = ({
  checkSubscription = checkUserActiveSubscription,
  getVipChatIds = getActiveVipChatIds,
  generateInvite = createOneTimeInviteLink,
  telegram = bot.telegram,
} = {}) => {
  const router = Router();
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const PLAN_PRIORITY = { LIFETIME: 3, MONTHLY: 2, TRIAL: 1 };

const activeVipSubscriptionWhere = (now) => ({
  status: 'ACTIVE',
  OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
});

const pickHighestPrioritySubscription = (subscriptions = []) => {
  if (!Array.isArray(subscriptions) || subscriptions.length === 0) return null;
  return subscriptions.reduce((best, current) => {
    if (!best) return current;
    return (PLAN_PRIORITY[current.planType] || 0) > (PLAN_PRIORITY[best.planType] || 0)
      ? current
      : best;
  }, null);
};

// GET /api/users - ទាញយកបញ្ជីអ្នកប្រើប្រាស់ដោយគាំទ្រ Pagination, Search និង Filter (ALL, VIP, ACTIVE)
router.get('/', async (req, res) => {
  try {
    const { page, limit, skip, search } = parsePaginationParams(req.query);
    const filter = typeof req.query.filter === 'string' ? req.query.filter.trim().toUpperCase() : 'ALL';
    const now = new Date();

    const where = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
        { telegramId: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (filter === 'VIP') {
      // VIP = ACTIVE ហើយ (LIFETIME ឬ expire_date នៅអនាគត) — មិនរាប់ MONTHLY/TRIAL ដែលផុតកំណត់
      where.subscriptions = {
        some: activeVipSubscriptionWhere(now),
      };
    } else if (filter === 'ACTIVE') {
      where.lastActive = { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) };
    } else if (filter === 'BANNED') {
      where.isBanned = true;
    }

    const [rawUsers, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          subscriptions: {
            where: activeVipSubscriptionWhere(now),
            orderBy: { createdAt: 'desc' },
            select: { planType: true, expireDate: true },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    const users = rawUsers.map((u) => {
      const activeSub = pickHighestPrioritySubscription(u.subscriptions);
      return {
        ...u,
        vipPlan: activeSub?.planType || null,
        vipExpireDate: activeSub?.expireDate || null,
      };
    });

    res.json({
      success: true,
      count: users.length,
      data: users,
      pagination: buildPaginationMeta(page, limit, total),
    });
  } catch (error) {
    sendServerError(req, res, error, { field: 'message' });
  }
});

// GET /api/users/:id
router.get('/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isFinite(userId)) {
      return res.status(400).json({ success: false, error: 'Invalid user ID' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    res.json({ success: true, data: user });
  } catch (error) {
    sendServerError(req, res, error, { field: 'message' });
  }
});

// POST /api/users - បង្កើត User ថ្មីពី Admin Dashboard
router.post('/', async (req, res) => {
  try {
    const { telegramId, name, username, planType = 'NONE', isBanned = false } = req.body || {};
    const cleanTelegramId = String(telegramId || '').trim();
    const cleanName = String(name || '').trim();
    const cleanUsername = username ? String(username).trim().replace(/^@+/, '') : null;
    const normalizedPlan = String(planType || 'NONE').trim().toUpperCase();
    const VALID_CREATE_PLANS = new Set(['NONE', 'MONTHLY', 'LIFETIME']);
    if (!VALID_CREATE_PLANS.has(normalizedPlan)) {
      return res.status(400).json({
        success: false,
        error: `planType មិនត្រឹមត្រូវ (${normalizedPlan}) — ប្រើបានតែ NONE, MONTHLY, ឬ LIFETIME`,
      });
    }

    if (!cleanTelegramId || !cleanName) {
      return res.status(400).json({
        success: false,
        error: 'Telegram ID និង ឈ្មោះ (Name) គឺចាំបាច់',
      });
    }

    const existing = await prisma.user.findUnique({
      where: { telegramId: cleanTelegramId },
    });
    if (existing) {
      return res.status(409).json({
        success: false,
        error: 'Telegram ID នេះមានក្នុងប្រព័ន្ធរួចហើយ',
      });
    }

    const created = await prisma.user.create({
      data: {
        telegramId: cleanTelegramId,
        name: cleanName,
        username: cleanUsername || null,
        isBanned: Boolean(isBanned),
      },
    });

    if (normalizedPlan === 'MONTHLY' || normalizedPlan === 'LIFETIME') {
      await prisma.subscription.create({
        data: {
          userId: created.id,
          planType: normalizedPlan,
          status: 'ACTIVE',
          expireDate: normalizedPlan === 'MONTHLY' ? new Date(Date.now() + THIRTY_DAYS_MS) : null,
        },
      });
    }

    return res.status(201).json({
      success: true,
      data: {
        ...created,
        vipPlan: normalizedPlan === 'MONTHLY' || normalizedPlan === 'LIFETIME' ? normalizedPlan : null,
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// PUT /api/users/:id - កែប្រែព័ត៌មាន User និង VIP Plan
router.put('/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isFinite(userId)) {
      return res.status(400).json({ success: false, error: 'Invalid user ID' });
    }

    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ User នេះទេ' });
    }

    const { name, username, planType, isBanned } = req.body || {};
    const cleanName = name !== undefined ? String(name).trim() : existing.name;
    if (!cleanName) {
      return res.status(400).json({ success: false, error: 'ឈ្មោះ (Name) មិនអាចទទេបានទេ' });
    }

    const cleanUsername =
      username !== undefined
        ? String(username).trim().replace(/^@+/, '') || null
        : existing.username;

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        name: cleanName,
        username: cleanUsername,
        ...(isBanned !== undefined ? { isBanned: Boolean(isBanned) } : {}),
      },
    });

    if (isBanned !== undefined) {
      clearBannedUserCache(existing.telegramId);
    }

    let shouldRemoveFromVip = Boolean(isBanned);
    if (planType !== undefined) {
      const normalizedPlan = String(planType).trim().toUpperCase();
      const VALID_UPDATE_PLANS = new Set(['NONE', 'MONTHLY', 'LIFETIME', 'TRIAL']);
      if (!VALID_UPDATE_PLANS.has(normalizedPlan)) {
        return res.status(400).json({
          success: false,
          error: `planType មិនត្រឹមត្រូវ (${normalizedPlan})`,
        });
      }
      if (normalizedPlan === 'NONE') {
        shouldRemoveFromVip = true;
        await prisma.subscription.updateMany({
          where: { userId, status: 'ACTIVE' },
          data: { status: 'CANCELLED' },
        });
      } else if (normalizedPlan === 'MONTHLY' || normalizedPlan === 'LIFETIME') {
        await prisma.subscription.updateMany({
          where: { userId, status: 'ACTIVE' },
          data: { status: 'CANCELLED' },
        });
        await prisma.subscription.create({
          data: {
            userId,
            planType: normalizedPlan,
            status: 'ACTIVE',
            expireDate: normalizedPlan === 'MONTHLY' ? new Date(Date.now() + THIRTY_DAYS_MS) : null,
          },
        });
      }
    }

    if (shouldRemoveFromVip) {
      ensureNonVipRemovedFromVipChats(existing.telegramId).catch(() => {});
    }

    return res.json({ success: true, data: updated });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// DELETE /api/users/:id - លុប User
router.delete('/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isFinite(userId)) {
      return res.status(400).json({ success: false, error: 'Invalid user ID' });
    }
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ User នេះទេ' });
    }
    await prisma.user.delete({ where: { id: userId } });
    ensureNonVipRemovedFromVipChats(existing.telegramId).catch(() => {});
    return res.json({ success: true, message: 'បានលុប User ជោគជ័យ' });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/users/:id/invite - បង្កើត One-Time VIP Invite Link (ប្រើបានតែ ១ ដង) និងផ្ញើទៅ User
router.post('/:id/invite', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isFinite(userId)) {
      return res.status(400).json({ success: false, error: 'Invalid user ID' });
    }

    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ User នេះទេ' });
    }

    if (existing.isBanned) {
      return res.status(400).json({
        success: false,
        error: 'មិនអាចបង្កើត Invite Link សម្រាប់ User ដែលត្រូវបាន Ban ទេ',
      });
    }

    const subStatus = await checkSubscription(existing.telegramId);
    if (!subStatus?.hasAccess) {
      return res.status(400).json({
        success: false,
        error: 'សូមបើកកញ្ចប់ VIP ឱ្យ User នេះជាមុនសិន (ដើម្បីកុំឱ្យប្រព័ន្ធដកចេញវិញ)',
      });
    }

    const numericUserId = Number(existing.telegramId);
    if (Number.isFinite(numericUserId) && typeof telegram?.unbanChatMember === 'function') {
      const vipChatIds = await getVipChatIds().catch(() => []);
      await Promise.allSettled(
        Array.from(vipChatIds).map((chatId) =>
          telegram.unbanChatMember(chatId, numericUserId, { only_if_banned: true })
        )
      );
    }

    const inviteRes = await generateInvite({
      telegramId: existing.telegramId,
      name: `AdminInvite-${existing.id}`,
      expireHours: 24,
    });

    if (!inviteRes?.success || !inviteRes?.inviteLink) {
      return res.status(502).json({
        success: false,
        error: inviteRes?.error || 'មិនអាចបង្កើត One-Time Invite Link បានទេ',
      });
    }

    const inviteLink = inviteRes.inviteLink;
    const shareMessage = buildAdminInvitePlainText(inviteLink);
    let dmSent = false;

    if (typeof telegram?.sendMessage === 'function') {
      try {
        await telegram.sendMessage(existing.telegramId, shareMessage, {
          link_preview_options: { is_disabled: true },
          ...Markup.inlineKeyboard([
            [Markup.button.url('💎 ចូល VIP Channel ឥឡូវនេះ', inviteLink)],
          ]),
        });
        dmSent = true;
      } catch {
        dmSent = false;
      }
    }

    return res.json({
      success: true,
      data: {
        inviteLink,
        shareMessage,
        dmSent,
        memberLimit: 1,
        expireHours: 24,
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

  return router;
};

export default createUsersRouter();
