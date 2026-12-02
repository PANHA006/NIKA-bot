import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';
import { checkUserActiveSubscription } from '../../services/paymentService.js';
import { getFreeChannelLinks } from '../../services/channelService.js';
import { mainMenuKeyboard } from '../../config/keyboards.js';
import { paymentCommandHandler } from './payment.js';
import {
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
  fetchFreeChannelLinks = getFreeChannelLinks,
  openPayment = paymentCommandHandler,
} = {}) => {
  return async (ctx) => {
    const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';
    const safeName = escapeHtml(firstName);
    const telegramId = ctx.from?.id;
    const startPayload =
      ctx.startPayload || ctx.message?.text?.trim().split(/\s+/)[1] || '';

    // ទាញយកទិន្នន័យ User, ស្ថានភាព VIP និង Free Channel Links ព្រមគ្នា
    const [{ isNew }, subStatus, freeLinks] = await Promise.all([
      getOrCreateUser(ctx.from),
      checkSubscription(telegramId),
      fetchFreeChannelLinks().catch(() => ({})),
    ]);

    if (startPayload === 'buy_vip') {
      await openPayment(ctx);
      return;
    }

    const greetingBadge = isNew ? '🎉 សមាជិកថ្មី' : '👋 សូមស្វាគមន៍មកវិញ';

    // ១. សារស្វាគមន៍ខ្លី + បង្ហាញ Bottom Reply Keyboard
    await ctx.reply(
      `👋 <b>សួស្ដី ${safeName}!</b> ${greetingBadge} មកកាន់ <b>NIKA VIP Bot</b> 🚀`,
      {
        parse_mode: 'HTML',
        ...mainMenuKeyboard,
      }
    );

    // ២. កាតព័ត៌មានស្ថានភាព VIP ឬកញ្ចប់សេវាកម្ម
    if (subStatus.hasAccess) {
      const expDate = subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleDateString('km-KH') : 'N/A';
      const membershipBlock = subStatus.planType === 'LIFETIME'
        ? `💎 <b>សមាជិកភាព:</b> 👑 VIP Lifetime (មួយជីវិត)\n`
        : `💎 <b>សមាជិកភាព:</b> 🌟 VIP Monthly\n⏳ <b>ផុតកំណត់នៅ:</b> ${expDate}\n`;

      const vipMessage =
        `💎 <b>ស្ថានភាពសមាជិកភាព VIP របស់អ្នក! 🎁</b>\n\n` +
        `<blockquote>` +
        membershipBlock +
        `⚡ <b>សិទ្ធិចូល Channel:</b> ✅ សកម្ម (Active Member)\n` +
        `🛡️ <b>ការការពារ:</b> អាចទាញយក Link ថ្មីបានជានិច្ចពេល Channel ខូច` +
        `</blockquote>\n\n` +
        `👉 <b>ចុចប៊ូតុងខាងក្រោមដើម្បីចូល Channel របស់អ្នក៖</b>`;

      const vipKeyboard = Markup.inlineKeyboard([
        [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
        getFreeChannelButtonsRow(freeLinks),
        [
          Markup.button.callback('ℹ️ ពិនិត្យថ្ងៃផុតកំណត់', 'btn_check_sub'),
          Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin'),
        ],
      ]);

      await ctx.reply(vipMessage, {
        parse_mode: 'HTML',
        ...vipKeyboard,
      });
    } else {
      const plansMessage =
        `💎 <b>NIKA VIP Private Channel</b>\n\n` +
        `<blockquote>` +
        `🌟 <b>VIP Monthly:</b> $1.00 / ៣០ ថ្ងៃ (ស្វ័យប្រវត្តិ)\n` +
        `👑 <b>VIP Lifetime:</b> $5.00 / មួយជីវិត (ចំណេញបំផុត)\n` +
        `⚡ <b>សេវាកម្ម:</b> ទទួល Invite Link ភ្លាមៗ និងធានាសុវត្ថិភាព Channel` +
        `</blockquote>\n\n` +
        `👉 <b>ជ្រើសរើសកញ្ចប់ខាងក្រោម ឬសាកល្បង Channel ឥតគិតថ្លៃ៖</b>`;

      const plansKeyboard = Markup.inlineKeyboard([
        [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_view_plans')],
        getFreeChannelButtonsRow(freeLinks),
        [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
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
      await ctx.reply(
        `🌟 <b>ស្ថានភាពសមាជិកភាព:</b>\n\n` +
        `<blockquote>` +
        `📦 <b>កញ្ចប់:</b> VIP Monthly ($1/ខែ)\n` +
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
