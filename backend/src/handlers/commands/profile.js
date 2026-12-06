import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';
import {
  checkUserActiveSubscription,
  ensureNonVipRemovedFromVipChats,
} from '../../services/paymentService.js';
import { getEffectivePricingForUser } from '../../services/promotionService.js';
import { formatUsdShort } from '../../config/pricing.js';

const escapeHtml = (text) => {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

export const createProfileHandler = ({
  getOrCreateUser = findOrCreateUser,
  checkSubscription = checkUserActiveSubscription,
  getPricing = getEffectivePricingForUser,
  ensureNonVipRemoved = ensureNonVipRemovedFromVipChats,
} = {}) => {
  return async (ctx) => {
    const { user } = await getOrCreateUser(ctx.from);

    if (!user) {
      await ctx.reply('⚠️ មិនអាចទាញយកព័ត៌មាន Profile បានទេនៅពេលនេះ។ សូមព្យាយាមម្តងទៀត!');
      return;
    }

    const [subStatus, pricing] = await Promise.all([
      checkSubscription(ctx.from?.id),
      getPricing(ctx.from?.id).catch(() => getEffectivePricingForUser(null)),
    ]);

    const buyVipLabel = `🌟 ជាវកញ្ចប់ VIP (${formatUsdShort(pricing.monthly.effectivePrice)} / ${formatUsdShort(pricing.lifetime.effectivePrice)})`;

    const createdAt = new Date(user.createdAt).toLocaleDateString('km-KH', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const fullName = user.name || 'Telegram User';
    const currentUsername = ctx.from?.username || user.username;
    const usernameDisplay = currentUsername
      ? `@${escapeHtml(currentUsername)}`
      : 'មិនមាន';

    let vipDisplay = '💎 <b>សមាជិកភាព:</b> ⚪ <b>Free User</b> (មិនទាន់មានកញ្ចប់ VIP)';
    let keyboard = Markup.inlineKeyboard([
      [Markup.button.callback(buyVipLabel, 'btn_view_plans')],
    ]);

    if (!subStatus.hasAccess && ctx.from?.id) {
      ensureNonVipRemoved(ctx.from.id).catch(() => {});
    }

    if (subStatus.hasAccess) {
      if (subStatus.planType === 'LIFETIME') {
        vipDisplay =
          `💎 <b>សមាជិកភាព:</b> 👑 <b>VIP Lifetime</b>\n` +
          `⏳ <b>សុពលភាព:</b> គ្មានថ្ងៃផុតកំណត់ (មួយជីវិត)`;
        keyboard = Markup.inlineKeyboard([
          [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
        ]);
      } else if (subStatus.planType === 'TRIAL') {
        const expDateTime = subStatus.expireDate
          ? new Date(subStatus.expireDate).toLocaleString('km-KH')
          : 'N/A';
        vipDisplay =
          `💎 <b>សមាជិកភាព:</b> 🎁 <b>VIP Free Trial (១ ថ្ងៃ)</b>\n` +
          `⏳ <b>ផុតកំណត់នៅ:</b> ${expDateTime}`;
        keyboard = Markup.inlineKeyboard([
          [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
          [Markup.button.callback(buyVipLabel, 'btn_view_plans')],
        ]);
      } else {
        const expDate = subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleDateString('km-KH') : 'N/A';
        vipDisplay =
          `💎 <b>សមាជិកភាព:</b> 🌟 <b>VIP Monthly</b>\n` +
          `⏳ <b>ផុតកំណត់នៅ:</b> ${expDate}`;
        keyboard = Markup.inlineKeyboard([
          [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
        ]);
      }
    }

    const profileMessage =
      `👤 <b>ព័ត៌មានគណនីរបស់អ្នក (Your Profile):</b>\n\n` +
      `🆔 <b>Telegram ID:</b> <code>${escapeHtml(user.telegramId)}</code>\n` +
      `👤 <b>ឈ្មោះ:</b> ${escapeHtml(fullName)}\n` +
      `🔖 <b>Username:</b> ${usernameDisplay}\n` +
      `📅 <b>ថ្ងៃចុះឈ្មោះ:</b> ${createdAt}\n` +
      `${vipDisplay}\n\n` +
      `💾 <i>ទិន្នន័យត្រូវបានរក្សាទុក</i>`;

    await ctx.replyWithHTML(profileMessage, keyboard);
  };
};

/**
 * Handle /profile command
 * បង្ហាញព័ត៌មានគណនី និងស្ថានភាព VIP Subscription
 */
export const profileCommandHandler = createProfileHandler();
