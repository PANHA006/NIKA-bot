import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';
import { checkUserActiveSubscription } from '../../services/paymentService.js';
import { createOneTimeInviteLink } from '../../services/channelService.js';

/**
 * Handle /start command
 * ឆ្លើយតបសារស្វាគមន៍ រក្សាទុក User និងបង្ហាញជម្រើសកញ្ចប់សេវាកម្ម VIP
 */
export const startCommandHandler = async (ctx) => {
  const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';
  const telegramId = ctx.from?.id;

  // ១. រក្សាទុក ឬទាញយកទិន្នន័យពី Database
  const { isNew } = await findOrCreateUser(ctx.from);

  // ២. ពិនិត្យមើលថាតើ User មាន Subscription VIP សកម្មឬនៅ
  const subStatus = await checkUserActiveSubscription(telegramId);

  let welcomeMessage = '';
  let keyboard = null;

  if (subStatus.hasAccess) {
    const planText = subStatus.planType === 'LIFETIME' 
      ? '👑 VIP Lifetime (មួយជីវិត)' 
      : `🌟 VIP Monthly (ផុតកំណត់៖ ${subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleDateString('km-KH') : 'N/A'})`;

    welcomeMessage =
      `👋 **សួស្ដី ${firstName}!**\n\n` +
      `🎉 **អ្នកជាសមាជិក VIP សកម្មស្រាប់៖** ${planText}\n\n` +
      `👉 ប្រសិនបើអ្នកត្រូវការចូល Channel ម្ដងទៀត ឬ Channel ចាស់មានបញ្ហា សូមចុចប៊ូតុងខាងក្រោមដើម្បីទទួល Invite Link ថ្មី៖`;

    keyboard = Markup.inlineKeyboard([
      [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
      [Markup.button.callback('ℹ️ ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព', 'btn_check_sub')],
    ]);
  } else {
    const greetingStatus = isNew
      ? '🎉 **សូមស្វាគមន៍សមាជិកថ្មី!** គណនីរបស់អ្នកត្រូវបានបង្កើតដោយជោគជ័យ។'
      : '👋 **រីករាយដែលបានជួបអ្នកម្ដងទៀត!**';

    welcomeMessage =
      `👋 **សួស្ដី ${firstName}!**\n\n` +
      `${greetingStatus}\n\n` +
      `🤖 ខ្ញុំជា Bot ស្វ័យប្រវត្តសម្រាប់ផ្ដល់សិទ្ធិចូលរួម **VIP Private Channel**។\n\n` +
      `🌟 **កញ្ចប់សេវាកម្មពិសេសដែលមាន៖**\n` +
      `• 1️⃣ **VIP Monthly:** **$1.00 / ខែ** (សុពលភាព ៣០ ថ្ងៃ)\n` +
      `• 2️⃣ **VIP Lifetime:** **$5.00 មួយជីវិត** (ប្រើប្រាស់រហូត គ្មានថ្ងៃផុតកំណត់)\n\n` +
      `👉 សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួម ឬជាវកញ្ចប់ឥឡូវនេះ៖`;

    keyboard = Markup.inlineKeyboard([
      [Markup.button.callback('📢 ចូលរួម VIP Channel ($1 / $5)', 'btn_view_plans')],
      [
        Markup.button.callback('👋 សារស្វាគមន៍', 'btn_welcome'),
        Markup.button.callback('ℹ️ អំពី Bot', 'btn_info'),
      ],
    ]);
  }

  await ctx.replyWithMarkdown(welcomeMessage, keyboard);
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
      '⚠️ អ្នកមិនទាន់ជាសមាជិក VIP ឬសមាជិកភាពរបស់អ្នកបានផុតកំណត់ហើយ។\n👉 សូមចុច /payment ឬ /start ដើម្បីជ្រើសរើសកញ្ចប់ថ្មី!'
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
    `✅ **នេះជា One-Time Invite Link ថ្មីរបស់អ្នក៖**\n\n` +
    `• តំណភ្ជាប់នេះប្រើបានសម្រាប់តែអ្នក ១ នាក់គត់\n` +
    `• មានសុពលភាពរយៈពេល ២៤ ម៉ោង\n` +
    `• បើ Channel ចាស់ជួបបញ្ហា លីងនេះនឹងនាំអ្នកចូល Channel ថ្មីដោយស្វ័យប្រវត្តិ។`,
    { parse_mode: 'Markdown', ...keyboard }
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
      await ctx.reply('👑 **ស្ថានភាព៖** អ្នកជាសមាជិក **VIP Lifetime (មួយជីវិត)** ដោយគ្មានថ្ងៃផុតកំណត់ឡើយ!');
    } else {
      const expDate = subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleString('km-KH') : 'N/A';
      await ctx.reply(`🌟 **ស្ថានភាព៖** អ្នកជាសមាជិក **VIP Monthly ($1/ខែ)**\n⏳ កាលបរិច្ឆេទផុតកំណត់៖ ${expDate}`);
    }
  } else {
    await ctx.reply('ℹ️ អ្នកមិនទាន់មានកញ្ចប់សមាជិកភាពសកម្មនៅឡើយទេ។ សូមចុច /payment ដើម្បីជាវកញ្ចប់។');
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
    `🤖 **អំពី NIKA Telegram Bot៖**\n` +
    `• បច្ចេកវិទ្យា៖ Node.js (Telegraf) + PostgreSQL (Prisma ORM)\n` +
    `• Payment Gateway៖ គាំទ្រការទូទាត់ស្វ័យប្រវត្តិតាម KHQR (lorndavid.online)\n` +
    `• Channel Security៖ One-Time Invite Link (member_limit: 1)\n` +
    `• Disaster Recovery៖ ធានាសមាជិកភាពទោះបី Channel ចាស់ខូច`
  );
};
