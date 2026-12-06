import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';
import {
  checkUserActiveSubscription,
  claimFreeTrial,
  hasUsedFreeTrial,
} from '../../services/paymentService.js';
import {
  createOneTimeInviteLink,
  getFreeChannelLinks,
} from '../../services/channelService.js';
import { mainMenuKeyboard } from '../../config/keyboards.js';
import { getEffectivePricingForUser } from '../../services/promotionService.js';
import { BASE_PRICES, formatUsdFull, formatUsdShort } from '../../config/pricing.js';
import { paymentCommandHandler } from './payment.js';
import { buildFreeTrialButton } from './support.js';
import {
  buildVipChannelWelcomeCard,
  myChannelCommandHandler,
  escapeHtml,
  getFreeChannelButtonsRow,
} from './mychannel.js';

/**
 * បង្កើត Handler សម្រាប់ /start command (អាច inject dependencies សម្រាប់ unit testing)
 */
export const createStartHandler = ({
  getOrCreateUser = findOrCreateUser,
  checkSubscription = checkUserActiveSubscription,
  checkFreeTrial = hasUsedFreeTrial,
  fetchFreeChannelLinks = getFreeChannelLinks,
  createInviteLink = createOneTimeInviteLink,
  getPricing = getEffectivePricingForUser,
  openPayment = paymentCommandHandler,
} = {}) => {
  return async (ctx) => {
    const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';
    const safeName = escapeHtml(firstName);
    const telegramId = ctx.from?.id;
    const startPayload =
      ctx.startPayload || ctx.message?.text?.trim().split(/\s+/)[1] || '';

    // ទាញយកទិន្នន័យ User, ស្ថានភាព VIP, ប្រវត្តិ Free Trial, តម្លៃ Promotion និង Free Channel Links ព្រមគ្នា
    const [{ isNew }, subStatus, trialStatus, freeLinks, pricing] = await Promise.all([
      getOrCreateUser(ctx.from),
      checkSubscription(telegramId),
      checkFreeTrial(telegramId).catch(() => ({ used: false })),
      fetchFreeChannelLinks().catch(() => ({})),
      getPricing(telegramId).catch(() => getEffectivePricingForUser(null)),
    ]);

    if (startPayload === 'buy_vip') {
      await openPayment(ctx);
      return;
    }

    const greetingBadge = isNew ? '🎉 សមាជិកថ្មី' : '👋 សូមស្វាគមន៍មកវិញ';
    const greetingHeader = `👋 <b>សួស្ដី ${safeName}!</b> ${greetingBadge} មកកាន់ <b>NIKA VIP Bot</b> 🚀`;
    const videoContentLine = `🎬 <b>មាតិកា:</b> មានវីដេអូ និងរឿងភាគថ្មីៗជាច្រើននៅក្នុង Channel របស់យើង!\n`;

    await ctx.reply(greetingHeader, {
      parse_mode: 'HTML',
      ...mainMenuKeyboard,
    });

    // កាតព័ត៌មានស្ថានភាព VIP ឬកញ្ចប់សេវាកម្ម
    if (subStatus.hasAccess) {
      const linkResult = await createInviteLink({
        telegramId,
        name: firstName,
        expireHours: 24,
      });

      const card = buildVipChannelWelcomeCard({
        firstName,
        subStatus,
        inviteLink: linkResult.inviteLink,
        freeLinks,
      });

      await ctx.reply(card.text, card.extra);
    } else {
      const monthlyText = pricing.monthly.hasDiscount
        ? `<s>${formatUsdFull(pricing.monthly.basePrice)}</s> ➜ <b>${formatUsdFull(pricing.monthly.effectivePrice)}</b>`
        : `${formatUsdFull(pricing.monthly.effectivePrice)}`;
      const lifetimeText = pricing.lifetime.hasDiscount
        ? `<s>${formatUsdFull(pricing.lifetime.basePrice)}</s> ➜ <b>${formatUsdFull(pricing.lifetime.effectivePrice)}</b>`
        : `${formatUsdFull(pricing.lifetime.effectivePrice)}`;

      const plansMessage =
        `💎 <b>NIKA VIP Private Channel</b>\n\n` +
        `<blockquote>` +
        `🌟 <b>VIP Monthly:</b> ${monthlyText} / ៣០ ថ្ងៃ (ស្វ័យប្រវត្តិ)\n` +
        `👑 <b>VIP Lifetime:</b> ${lifetimeText} / មួយជីវិត (ចំណេញបំផុត)\n` +
        videoContentLine +
        `⚡ <b>សេវាកម្ម:</b> ទទួល Invite Link ភ្លាមៗ និងធានាសុវត្ថិភាព Channel` +
        `</blockquote>\n\n` +
        `👉 <b>ជ្រើសរើសកញ្ចប់ខាងក្រោម ឬសាកល្បង Channel ឥតគិតថ្លៃ៖</b>`;

      const plansKeyboard = Markup.inlineKeyboard([
        [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_view_plans')],
        getFreeChannelButtonsRow(freeLinks),
        [buildFreeTrialButton(Boolean(trialStatus?.used))],
        [Markup.button.callback('💬 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
      ]);

      await ctx.reply(plansMessage, {
        parse_mode: 'HTML',
        ...plansKeyboard,
      });
    }
  };
};

/**
 * Handle /start command
 */
export const startCommandHandler = createStartHandler();

/**
 * Handle callback ពេល User ចុច "ចូល VIP Channel របស់ខ្ញុំ" (Disaster Recovery & Link retrieval)
 */
export const myChannelButtonHandler = async (ctx) => {
  await myChannelCommandHandler(ctx);
};

/**
 * Handle callback ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព
 */
export const checkSubscriptionButtonHandler = async (ctx) => {
  await ctx.answerCbQuery();
  const telegramId = ctx.from?.id;
  const subStatus = await checkUserActiveSubscription(telegramId);

  if (subStatus.hasAccess) {
    if (subStatus.planType === 'LIFETIME') {
      await ctx.reply(
        `👑 <b>ស្ថានភាពសមាជិកភាព:</b>\n\n` +
        `<blockquote>` +
        `💎 <b>កញ្ចប់:</b> VIP Lifetime (មួយជីវិត)\n` +
        `⏳ <b>សុពលភាព:</b> គ្មានថ្ងៃផុតកំណត់ឡើយ (អមតៈ)` +
        `</blockquote>`,
        { parse_mode: 'HTML' }
      );
    } else {
      const expDate = subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleString('km-KH') : 'N/A';
      const planLabel =
        subStatus.planType === 'TRIAL'
          ? '🎁 VIP Free Trial (១ ថ្ងៃ)'
          : `🌟 VIP Monthly (${formatUsdShort(BASE_PRICES.MONTHLY)}/ខែ)`;
      await ctx.reply(
        `🌟 <b>ស្ថានភាពសមាជិកភាព:</b>\n\n` +
        `<blockquote>` +
        `📦 <b>កញ្ចប់:</b> ${planLabel}\n` +
        `⏳ <b>កាលបរិច្ឆេទផុតកំណត់:</b> ${expDate}` +
        `</blockquote>`,
        { parse_mode: 'HTML' }
      );
    }
  } else {
    await ctx.reply('ℹ️ អ្នកមិនទាន់មានកញ្ចប់សមាជិកភាពសកម្មនៅឡើយទេ។ សូមចុច "💳 Buy VIP" ដើម្បីជាវកញ្ចប់។');
  }
};

export const welcomeButtonHandler = async (ctx) => {
  const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';
  await ctx.answerCbQuery();
  await ctx.reply(
    `✨ អរគុណ ${firstName} ដែលបានចុចប៊ូតុងស្វាគមន៍!\n` +
    `សូមជូនពរឱ្យអ្នកមានថ្ងៃដ៏រីករាយ និងពោរពេញដោយស្នាមញញឹម! 😊🌟`
  );
};

export const infoButtonHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply(
    `🤖 <b>អំពី NIKA Telegram Bot៖</b>\n\n` +
    `<blockquote>` +
    `• បច្ចេកវិទ្យា៖ Node.js (Telegraf) + PostgreSQL (Prisma ORM)\n` +
    `• Payment Gateway៖ គាំទ្រការទូទាត់ស្វ័យប្រវត្តិតាម KHQR\n` +
    `• Channel Security៖ One-Time Invite Link (member_limit: 1)\n` +
    `• Disaster Recovery៖ ធានាសមាជិកភាពទោះបី Channel ចាស់ខូច` +
    `</blockquote>`,
    { parse_mode: 'HTML' }
  );
};

/**
 * Handle callback ពេល User ចុចប៊ូតុង "🎁 Free Trial (1 ថ្ងៃ)"
 */
export const createFreeTrialButtonHandler = ({
  claimTrial = claimFreeTrial,
} = {}) => {
  return async (ctx) => {
    const result = await claimTrial(ctx.from);

    if (result.ok) {
      await ctx.answerCbQuery('🎁 បានបើក VIP Free Trial 1 ថ្ងៃជូនអ្នកហើយ!');
      const expText = result.expireDate
        ? new Date(result.expireDate).toLocaleString('km-KH')
        : '២៤ ម៉ោង';
      await ctx.reply(
        `✅ <b>Free Trial ១ ថ្ងៃត្រូវបានបើកដំណើរការ!</b>\n⏳ <b>ផុតកំណត់នៅ:</b> ${expText}\n\n` +
          `⚠️ <i>ពេលផុតកំណត់ ប្រព័ន្ធនឹងដកអ្នកចេញពី VIP Group/Channel ដោយស្វ័យប្រវត្តិ។</i>`,
        { parse_mode: 'HTML' }
      );
      return;
    }

    if (result.reason === 'ALREADY_VIP') {
      await ctx.answerCbQuery('💎 អ្នកជាសមាជិក VIP សកម្មស្រាប់ហើយ!', { show_alert: true });
      return;
    }

    if (result.reason === 'IN_PROGRESS') {
      await ctx.answerCbQuery('⏳ កំពុងដំណើរការ សូមរង់ចាំបន្តិច...');
      return;
    }

    if (result.reason === 'ALREADY_USED') {
      await ctx.answerCbQuery('⌛ Free Trial ១ ថ្ងៃរបស់អ្នកបានបញ្ចប់ហើយ (ប្រើបានតែ ១ ដង)!', {
        show_alert: true,
      });
      return;
    }

    await ctx.answerCbQuery('❌ មិនអាចបើក Free Trial បានទេ សូមព្យាយាមម្ដងទៀត។', { show_alert: true });
  };
};

export const freeTrialButtonHandler = createFreeTrialButtonHandler();

/**
 * Handle callback ពេល User ចុចប៊ូតុង "⌛ Free Trial End"
 */
export const freeTrialEndedButtonHandler = async (ctx) => {
  await ctx.answerCbQuery('⌛ អ្នកបានប្រើ Free Trial ១ ថ្ងៃរួចហើយ!', { show_alert: true });
  await ctx.reply(
    `⌛ <b>Free Trial ១ ថ្ងៃរបស់អ្នកបានបញ្ចប់ហើយ!</b>\n\n` +
      `សិទ្ធិ Free Trial អាចប្រើបានតែ ១ ដងគត់សម្រាប់គណនីនីមួយៗ។\n` +
      `👉 សូមជាវកញ្ចប់ VIP (${formatUsdShort(BASE_PRICES.MONTHLY)}/ខែ ឬ ${formatUsdShort(BASE_PRICES.LIFETIME)}/មួយជីវិត) ដើម្បីចូលទស្សនាបន្ត!`,
    {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('💳 ទិញកញ្ចប់ VIP ឥឡូវនេះ', 'btn_view_plans')],
      ]),
    }
  );
};
