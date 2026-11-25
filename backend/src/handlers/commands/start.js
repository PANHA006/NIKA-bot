import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';
import { checkUserActiveSubscription } from '../../services/paymentService.js';
import { createOneTimeInviteLink } from '../../services/channelService.js';
import { mainMenuKeyboard } from '../../config/keyboards.js';

/**
 * Handle /start command
 * ឆ្លើយតបសារស្វាគមន៍, បង្ហាញ Bottom Reply Keyboard, និងផ្ដល់ Inline Actions
 */
export const startCommandHandler = async (ctx) => {
  const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';
  const telegramId = ctx.from?.id;

  // ១. រក្សាទុក ឬទាញយកទិន្នន័យពី Database
  const { isNew } = await findOrCreateUser(ctx.from);

  // ២. ពិនិត្យមើលថាតើ User មាន Subscription VIP សកម្មឬនៅ
  const subStatus = await checkUserActiveSubscription(telegramId);

  const greetingStatus = isNew
    ? '🎉 **សូមស្វាគមន៍សមាជិកថ្មី!** គណនីរបស់អ្នកត្រូវបានបង្កើតដោយជោគជ័យ។'
    : '👋 **រីករាយដែលបានជួបអ្នកម្ដងទៀត!**';

  // ៣. បង្ហាញ Bottom Reply Keyboard ជាអចិន្ត្រៃយ៍លើទូរស័ព្ទ User
  await ctx.reply(
    `👋 **សួស្ដី ${firstName}!**\n\n${greetingStatus}\n\n` +
    `🤖 អ្នកអាចចុចប៊ូតុង Menu ខាងក្រោមអេក្រង់គ្រប់ពេលវេលា ដើម្បីប្រើប្រាស់មុខងារនីមួយៗបានយ៉ាងងាយស្រួល!`,
    {
      parse_mode: 'Markdown',
      ...mainMenuKeyboard,
    }
  );

  // ៤. បង្ហាញកាតកញ្ចប់សេវាកម្ម និង Inline Actions
  if (subStatus.hasAccess) {
    const planText = subStatus.planType === 'LIFETIME'
      ? '👑 VIP Lifetime (មួយជីវិត)'
      : `🌟 VIP Monthly (ផុតកំណត់៖ ${subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleDateString('km-KH') : 'N/A'})`;

    const vipMessage =
      `💎 **ស្ថានភាពសមាជិកភាព VIP របស់អ្នក៖**\n\n` +
      `• កញ្ចប់បច្ចុប្បន្ន៖ **${planText}**\n` +
      `• សិទ្ធិចូល Channel៖ **សកម្ម (Active)**\n\n` +
      `👉 ប្រសិនបើអ្នកត្រូវការចូល Channel ម្ដងទៀត ឬ Channel ចាស់មានបញ្ហា សូមចុចប៊ូតុងខាងក្រោមដើម្បីទទួល Invite Link ថ្មី៖`;

    const vipKeyboard = Markup.inlineKeyboard([
      [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
      [Markup.button.callback('ℹ️ ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព', 'btn_check_sub')],
    ]);

    await ctx.replyWithMarkdown(vipMessage, vipKeyboard);
  } else {
    const plansMessage =
      `🌟 **កញ្ចប់សេវាកម្ម VIP Channel ពិសេស៖**\n\n` +
      `• 1️⃣ **VIP Monthly:** **$1.00 / ខែ** (សុពលភាព ៣០ ថ្ងៃ)\n` +
      `• 2️⃣ **VIP Lifetime:** **$5.00 មួយជីវិត** (ប្រើប្រាស់រហូត គ្មានថ្ងៃផុតកំណត់)\n\n` +
      `👉 សូមចុចប៊ូតុងខាងក្រោមដើម្បីជាវកញ្ចប់ភ្លាមៗ៖`;

    const plansKeyboard = Markup.inlineKeyboard([
      [Markup.button.callback('📢 ចូលរួម VIP Channel ($1 / $5)', 'btn_view_plans')],
      [
        Markup.button.callback('👋 សារស្វាគមន៍', 'btn_welcome'),
        Markup.button.callback('ℹ️ អំពី Bot', 'btn_info'),
      ],
    ]);

    await ctx.replyWithMarkdown(plansMessage, plansKeyboard);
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
      '⚠️ អ្នកមិនទាន់ជាសមាជិក VIP ឬសមាជិកភាពរបស់អ្នកបានផុតកំណត់ហើយ។\n👉 សូមចុច /payment ឬចុចប៊ូតុងខាងក្រោមដើម្បីជ្រើសរើសកញ្ចប់ថ្មី!'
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
    `🤖 **អំពី NIKA Telegram Bot៖**\n` +
    `• បច្ចេកវិទ្យា៖ Node.js (Telegraf) + PostgreSQL (Prisma ORM)\n` +
    `• Payment Gateway៖ គាំទ្រការទូទាត់ស្វ័យប្រវត្តិតាម KHQR (lorndavid.online)\n` +
    `• Channel Security៖ One-Time Invite Link (member_limit: 1)\n` +
    `• Disaster Recovery៖ ធានាសមាជិកភាពទោះបី Channel ចាស់ខូច\n` +
    `• Keyboard Navigation៖ ប៊ូតុងបញ្ជាខាងក្រោមអេក្រង់ងាយស្រួលចុច`
  );
};
