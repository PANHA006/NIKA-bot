import { Markup } from 'telegraf';

/**
 * Handle /payment command
 * បង្ហាញព័ត៌មានបង់ប្រាក់ កញ្ចប់សេវាកម្ម និងវិធីសាស្ត្រទូទាត់ (KHQR/ABA)
 */
export const paymentCommandHandler = async (ctx) => {
  const paymentMessage =
    `💳 **ព័ត៌មានអំពីការទូទាត់ និងកញ្ចប់សេវាកម្ម (Payment & Pricing):**\n\n` +
    `🌟 **កញ្ចប់សេវាកម្មដែលមាន៖**\n` +
    `1️⃣ **Basic Plan:** \$2 / ខែ (ប្រើមុខងារទូទៅ)\n` +
    `2️⃣ **Pro Plan:** \$5 / ខែ (ទាញយក Thumbnail មិនកំណត់ & Support 24/7)\n` +
    `3️⃣ **VIP Lifetime:** \$20 (ប្រើប្រាស់មួយជីវិត)\n\n` +
    `🇰🇭 **វិធីសាស្ត្រទូទាត់ប្រាក់៖**\n` +
    `• គាំទ្រការទូទាត់តាម **Bakong KHQR** ឬ **ABA Bank**\n` +
    `• បន្ទាប់ពីផ្ទេរប្រាក់រួច សូមផ្ញើវិក្កយបត្រ (Receipt) មកកាន់ Admin ដើម្បី Activate គណនី។`;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('📱 មើល KHQR បង់ប្រាក់', 'btn_pay_khqr')],
    [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')]
  ]);

  await ctx.replyWithMarkdown(paymentMessage, keyboard);
};

export const paymentKhqrHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply(
    `🏦 **ព័ត៌មានគណនី ABA / Bakong KHQR:**\n\n` +
    `• ឈ្មោះគណនី៖ **NIKA TELEGRAM BOT**\n` +
    `• លេខគណនី ABA៖ \`000 123 456\`\n` +
    `• រូបិយប័ណ្ណ៖ USD / KHR\n\n` +
    `👉 បន្ទាប់ពីផ្ទេររួច សូមផ្ញើរូបភាពវិក្កយបត្រចូលទីនេះដើម្បីបញ្ជាក់។`
  );
};

export const paymentAdminHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply('📞 សម្រាប់ព័ត៌មានលម្អិត សូមទាក់ទងមកកាន់ Admin តាម Telegram: @AdminSupport');
};
