import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';
import { checkUserActiveSubscription } from '../../services/paymentService.js';
import { createOneTimeInviteLink } from '../../services/channelService.js';
import { mainMenuKeyboard } from '../../config/keyboards.js';

/**
 * Handle /start command
 * ឆ្លើយតបសារស្វាគមន៍, បង្ហាញ Bottom Reply Keyboard, និងផ្ដល់កាតរចនាបថ Blockquote
 */
export const startCommandHandler = async (ctx) => {
  const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';
  const telegramId = ctx.from?.id;

  // ១. រក្សាទុក ឬទាញយកទិន្នន័យពី Database
  const { isNew } = await findOrCreateUser(ctx.from);

  // ២. ពិនិត្យមើលថាតើ User មាន Subscription VIP សកម្មឬនៅ
  const subStatus = await checkUserActiveSubscription(telegramId);

  const greetingStatus = isNew
    ? '🎉 <b>សូមស្វាគមន៍សមាជិកថ្មី!</b> គណនីរបស់អ្នកត្រូវបានបង្កើតដោយជោគជ័យ។'
    : '👋 <b>រីករាយដែលបានជួបអ្នកម្ដងទៀត!</b>';

  // ៣. បង្ហាញ Bottom Reply Keyboard ជាអចិន្ត្រៃយ៍លើទូរស័ព្ទ User
  await ctx.reply(
    `👋 <b>សួស្ដី ${firstName}!</b>\n\n${greetingStatus}\n\n` +
    `🤖 <i>អ្នកអាចចុចប៊ូតុង Menu ខាងក្រោមអេក្រង់គ្រប់ពេល ដើម្បីប្រើប្រាស់មុខងាររហ័ស!</i>`,
    {
      parse_mode: 'HTML',
      ...mainMenuKeyboard,
    }
  );

  // ៤. បង្ហាញកាតព័ត៌មានកញ្ចប់សេវាកម្មក្នុងរចនាបថ Blockquote ស្អាត
  if (subStatus.hasAccess) {
    const planText = subStatus.planType === 'LIFETIME'
      ? '👑 VIP Lifetime (មួយជីវិត)'
      : `🌟 VIP Monthly (ផុតកំណត់៖ ${subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleDateString('km-KH') : 'N/A'})`;

    const vipMessage =
      `💎 <b>ស្ថានភាពសមាជិកភាព VIP របស់អ្នក! 🎁</b>\n\n` +
      `<blockquote>` +
      `👑 <b>កញ្ចប់បច្ចុប្បន្ន:</b> ${planText}\n` +
      `⚡ <b>សិទ្ធិចូល Channel:</b> ✅ សកម្ម (Active Member)\n` +
      `🛡️ <b>ការការពារ:</b> អាចទាញយក Link ថ្មីបានជានិច្ចពេល Channel ខូច` +
      `</blockquote>\n\n` +
      `👉 <b>ចុចប៊ូតុងខាងក្រោមដើម្បីចូល Channel របស់អ្នក៖</b>`;

    const vipKeyboard = Markup.inlineKeyboard([
      [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
      [Markup.button.callback('ℹ️ ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព', 'btn_check_sub')],
    ]);

    await ctx.reply(vipMessage, {
      parse_mode: 'HTML',
      ...vipKeyboard,
    });
  } else {
    const plansMessage =
      `🎉 <b>កញ្ចប់សេវាកម្ម VIP ពិសេសមកដល់ហើយ! 🎁</b>\n` +
      `💎 <b>NIKA VIP Private Channel</b>\n\n` +
      `<blockquote>` +
      `🛒 <b>កញ្ចប់ទី ១:</b> 🌟 VIP Monthly ($1 / ខែ)\n` +
      `🎁 <b>សុពលភាព:</b> ៣០ ថ្ងៃ • ស្វ័យប្រវត្តិ\n` +
      `💲 <b>តម្លៃ:</b> $1.00 USD\n` +
      `⚡ <b>ការផ្ញើ:</b> ទទួល Invite Link ភ្លាម មិនត្រូវរង់ចាំ\n\n` +
      `🛒 <b>កញ្ចប់ទី ២:</b> 👑 VIP Lifetime (មួយជីវិត)\n` +
      `🎁 <b>សុពលភាព:</b> គ្មានថ្ងៃផុតកំណត់ • ចំណេញបំផុត\n` +
      `💲 <b>តម្លៃ:</b> $5.00 USD\n` +
      `⚡ <b>សុវត្ថិភាព:</b> ចូល Channel ថ្មីបានរហូតទោះ Channel ចាស់ខូច` +
      `</blockquote>\n\n` +
      `🌐 <b>Website:</b> https://lorndavid.online/\n` +
      `✅ <b>ចុចប៊ូតុងខាងក្រោមដើម្បីទិញ៖</b>`;

    const plansKeyboard = Markup.inlineKeyboard([
      [Markup.button.callback('🛒 ជាវកញ្ចប់ VIP ($1 / $5)', 'btn_view_plans')],
      [
        Markup.button.callback('👋 សារស្វាគមន៍', 'btn_welcome'),
        Markup.button.callback('ℹ️ អំពី Bot', 'btn_info'),
      ],
    ]);

    await ctx.reply(plansMessage, {
      parse_mode: 'HTML',
      ...plansKeyboard,
    });
  }
};

/**
 * Handle callback ពេល User ចុច "ចូល VIP Channel របស់ខ្ញុំ" (Disaster Recovery & Link retrieval)
 */
export const myChannelButtonHandler = async (ctx) => {
  await ctx.answerCbQuery();
  const telegramId = ctx.from?.id;
  const subStatus = await checkUserActiveSubscription(telegramId);

  if (!subStatus.hasAccess) {
    return ctx.reply(
      '⚠️ អ្នកមិនទាន់ជាសមាជិក VIP ឬសមាជិកភាពរបស់អ្នកបានផុតកំណត់ហើយ។\n👉 សូមចុចប៊ូតុង "💳 ជាវកញ្ចប់ ($1 / $5)" ដើម្បីជ្រើសរើសកញ្ចប់ថ្មី!'
    );
  }

  const linkResult = await createOneTimeInviteLink({
    telegramId,
    name: ctx.from?.first_name || 'VIP Member',
    expireHours: 24,
  });

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.url('🚀 ចុចទីនេះដើម្បីចូល Channel ឥឡូវនេះ', linkResult.inviteLink)],
  ]);

  await ctx.reply(
    `✅ <b>នេះជា One-Time Invite Link ថ្មីរបស់អ្នក! 🎁</b>\n\n` +
    `<blockquote>` +
    `🔒 <b>សុវត្ថិភាព:</b> ប្រើបានសម្រាប់តែអ្នក ១ នាក់គត់\n` +
    `⏳ <b>សុពលភាព:</b> មានរយៈពេល ២៤ ម៉ោង\n` +
    `🛡️ <b>Channel Protection:</b> នាំចូល Channel ថ្មីដោយស្វ័យប្រវត្តិតាម Database` +
    `</blockquote>\n\n` +
    `👉 <b>សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួមឥឡូវនេះ៖</b>`,
    { parse_mode: 'HTML', ...keyboard }
  );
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
    await ctx.reply('ℹ️ អ្នកមិនទាន់មានកញ្ចប់សមាជិកភាពសកម្មនៅឡើយទេ។ សូមចុច "💳 ជាវកញ្ចប់ ($1 / $5)" ដើម្បីជាវកញ្ចប់។');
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
