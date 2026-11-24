import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';

/**
 * Handle /start command
 * ឆ្លើយតបសារស្វាគមន៍ និងរក្សាទុកទិន្នន័យ User ទៅកាន់ Database
 */
export const startCommandHandler = async (ctx) => {
  const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';

  // រក្សាទុក ឬទាញយកទិន្នន័យពី Database
  const { isNew } = await findOrCreateUser(ctx.from);

  const greetingStatus = isNew 
    ? '🎉 **សូមស្វាគមន៍សមាជិកថ្មី!** ទិន្នន័យរបស់អ្នកត្រូវបានកត់ត្រាទុកដោយជោគជ័យ។'
    : '👋 **រីករាយដែលបានជួបអ្នកម្ដងទៀត!**';

  const welcomeMessage = 
    `👋 **សួស្ដី ${firstName}!**\n\n` +
    `${greetingStatus}\n\n` +
    `ខ្ញុំជា Bot ស្វ័យប្រវត្តសម្រាប់ស្វាគមន៍អ្នក។\n` +
    `👉 អ្នកអាចចុចប៊ូតុងខាងក្រោមដើម្បីសាកល្បង៖`;

  // ប៊ូតុង Inline Buttons សម្រាប់ឱ្យ User ចុច
  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('👋 ចុចទីនេះដើម្បីទទួលសារស្វាគមន៍', 'btn_welcome')],
    [Markup.button.callback('ℹ️ ព័ត៌មានអំពី Bot', 'btn_info')]
  ]);

  await ctx.replyWithMarkdown(welcomeMessage, keyboard);
};

/**
 * Handle callback queries (ពេល User ចុច Inline Buttons)
 */
export const welcomeButtonHandler = async (ctx) => {
  const firstName = ctx.from?.first_name || 'មិត្តភក្តិ';

  await ctx.answerCbQuery(); // បិទ loading indicator លើប៊ូតុង

  await ctx.reply(
    `✨ អរគុណ ${firstName} ដែលបានចុចប៊ូតុងស្វាគមន៍!\n` +
    `សូមជូនពរឱ្យអ្នកមានថ្ងៃដ៏រីករាយ និងពោរពេញដោយស្នាមញញឹម! 😊🌟`
  );
};

export const infoButtonHandler = async (ctx) => {
  await ctx.answerCbQuery();

  await ctx.reply(
    `🤖 **អំពី Bot នេះ៖**\n` +
    `• បច្ចេកវិទ្យា៖ Node.js (Telegraf) + PostgreSQL (Prisma ORM)\n` +
    `• ស្ថាបត្យកម្ម៖ Dockerized for AWS Hosting\n` +
    `• មុខងារ៖ រក្សាទុកទិន្នន័យ User និងឆ្លើយតបសារស្វ័យប្រវត្ត`
  );
};
