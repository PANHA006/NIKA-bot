import { Markup } from 'telegraf';

/**
 * Keyboard សម្រាប់ផ្ទាំងមគ្គុទ្ទេសក៍ /help
 */
export const getHelpKeyboard = () => {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('🖼️ ជំនួយ Video Thumbnail', 'help_thumb'),
      Markup.button.callback('💳 ជំនួយការបង់ប្រាក់', 'help_pay'),
    ],
    [
      Markup.button.callback('👤 របៀបមើល Profile', 'help_profile'),
      Markup.button.callback('📞 ទំនាក់ទំនង Support', 'help_support'),
    ],
  ]);
};

/**
 * Handle /help command
 * បង្ហាញការណែនាំ និងប៊ូតុងជ្រើសរើសជំនួយលម្អិត
 */
export const helpCommandHandler = async (ctx) => {
  const helpMessage =
    `📖 <b>មជ្ឈមណ្ឌលជំនួយ និងការណែនាំ (Help Center):</b>\n\n` +
    `សូមស្វាគមន៍មកកាន់មគ្គុទ្ទេសក៍ប្រើប្រាស់ Bot! ខាងក្រោមនេះជាបញ្ជី Commands សំខាន់ៗ៖\n\n` +
    `🚀 /start - ចាប់ផ្ដើមដំណើរការ Bot និងទទួលសារស្វាគមន៍\n` +
    `📖 /help - បង្ហាញមជ្ឈមណ្ឌលជំនួយ\n` +
    `👤 /profile - មើលព័ត៌មានគណនីរបស់អ្នកដែលបានរក្សាទុក\n` +
    `🖼️ /video_thumbnail - ព័ត៌មាន video, Thumbnail និង description\n` +
    `💳 /payment - ព័ត៌មានអំពីការបង់ប្រាក់ និងកញ្ចប់សេវាកម្ម\n\n` +
    `👉 <i>សូមចុចប៊ូតុងខាងក្រោមដើម្បីមើលការណែនាំលម្អិតតាមផ្នែកនីមួយៗ៖</i>`;

  await ctx.replyWithHTML(helpMessage, getHelpKeyboard());
};

/**
 * Callback Handlers នៅពេល User ចុចប៊ូតុងនីមួយៗក្នុងផ្ទាំង /help
 */

// ១. ពេលចុចប៊ូតុង "ជំនួយ Video Thumbnail"
export const helpThumbHandler = async (ctx) => {
  await ctx.answerCbQuery();

  const message =
    `🖼️ <b>ការណែនាំអំពីសេវាកម្ម Video Thumbnail:</b>\n\n` +
    `1️⃣ វាយ Command /video_thumbnail ឬចម្លង Link វីដេអូ\n` +
    `2️⃣ ផ្ញើ Link (YouTube, TikTok, Facebook) ចូលក្នុង Chat នេះ\n` +
    `3️⃣ Bot នឹងទាញយក៖\n` +
    `   • រូបភាព Thumbnail កម្រិតច្បាស់ (HD)\n` +
    `   • ចំណងជើងវីដេអូ និងស្ថិតិ Views\n` +
    `   • អត្ថបទពិពណ៌នា (Description) របស់វីដេអូ\n\n` +
    `💡 <i>ងាយស្រួល រហ័ស និងមិនគិតថ្លៃសម្រាប់ការសាកល្បង!</i>`;

  const backKeyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🔙 ត្រឡប់ទៅម៉ឺនុយជំនួយ', 'help_back')],
  ]);

  await ctx.editMessageText(message, { parse_mode: 'HTML', ...backKeyboard });
};

// ២. ពេលចុចប៊ូតុង "ជំនួយការបង់ប្រាក់"
export const helpPayHandler = async (ctx) => {
  await ctx.answerCbQuery();

  const message =
    `💳 <b>ការណែនាំអំពីការបង់ប្រាក់ (Payment Guide):</b>\n\n` +
    `• វាយ Command /payment ដើម្បីមើលកញ្ចប់សេវាកម្ម\n` +
    `• យើងខ្ញុំគាំទ្រការទូទាត់តាម <b>Bakong KHQR</b> និង <b>ABA Bank</b>\n` +
    `• បន្ទាប់ពីផ្ទេរប្រាក់រួច សូមផ្ញើរូបភាពវិក្កយបត្រ (Receipt) ចូលមក Chat នេះ\n` +
    `• Admin នឹងពិនិត្យ និង Activate គណនីរបស់អ្នកក្នុងរយៈពេល ៥ នាទី!`;

  const backKeyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🔙 ត្រឡប់ទៅម៉ឺនុយជំនួយ', 'help_back')],
  ]);

  await ctx.editMessageText(message, { parse_mode: 'HTML', ...backKeyboard });
};

// ៣. ពេលចុចប៊ូតុង "របៀបមើល Profile"
export const helpProfileHandler = async (ctx) => {
  await ctx.answerCbQuery();

  const message =
    `👤 <b>ការណែនាំអំពី Profile:</b>\n\n` +
    `• វាយ Command /profile ដើម្បីមើលព័ត៌មានរបស់អ្នក\n` +
    `• Bot នឹងបង្ហាញ៖ Telegram ID, ឈ្មោះ, Username (@username) និងកាលបរិច្ឆេទចូលរួមដំបូង\n` +
    `• ទិន្នន័យត្រូវបាន Update ស្វ័យប្រវត្តរាល់ពេលអ្នកប្ដូរឈ្មោះលើ Telegram!`;

  const backKeyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🔙 ត្រឡប់ទៅម៉ឺនុយជំនួយ', 'help_back')],
  ]);

  await ctx.editMessageText(message, { parse_mode: 'HTML', ...backKeyboard });
};

// ៤. ពេលចុចប៊ូតុង "ទំនាក់ទំនង Support"
export const helpSupportHandler = async (ctx) => {
  await ctx.answerCbQuery();

  const message =
    `📞 <b>ទំនាក់ទំនងផ្នែកបម្រើអតិថិជន (Customer Support):</b>\n\n` +
    `ប្រសិនបើអ្នកមានចម្ងល់ មានបញ្ហាបច្ចេកទេស ឬចង់ទិញកញ្ចប់សេវាកម្ម៖\n\n` +
    `• 💬 <b>Telegram Admin:</b> @AdminSupport\n` +
    `• ⏰ <b>ម៉ោងបម្រើសេវាកម្ម:</b> 8:00 AM - 10:00 PM (រៀងរាល់ថ្ងៃ)\n` +
    `• 📧 <b>Email:</b> support@nikabot.com`;

  const backKeyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🔙 ត្រឡប់ទៅម៉ឺនុយជំនួយ', 'help_back')],
  ]);

  await ctx.editMessageText(message, { parse_mode: 'HTML', ...backKeyboard });
};

// ៥. ពេលចុចប៊ូតុង "🔙 ត្រឡប់ទៅម៉ឺនុយជំនួយ"
export const helpBackHandler = async (ctx) => {
  await ctx.answerCbQuery();

  const helpMessage =
    `📖 <b>មជ្ឈមណ្ឌលជំនួយ និងការណែនាំ (Help Center):</b>\n\n` +
    `សូមស្វាគមន៍មកកាន់មគ្គុទ្ទេសក៍ប្រើប្រាស់ Bot! ខាងក្រោមនេះជាបញ្ជី Commands សំខាន់ៗ៖\n\n` +
    `🚀 /start - ចាប់ផ្ដើមដំណើរការ Bot និងទទួលសារស្វាគមន៍\n` +
    `📖 /help - បង្ហាញមជ្ឈមណ្ឌលជំនួយ\n` +
    `👤 /profile - មើលព័ត៌មានគណនីរបស់អ្នកដែលបានរក្សាទុក\n` +
    `🖼️ /video_thumbnail - ព័ត៌មាន video, Thumbnail និង description\n` +
    `💳 /payment - ព័ត៌មានអំពីការបង់ប្រាក់ និងកញ្ចប់សេវាកម្ម\n\n` +
    `👉 <i>សូមចុចប៊ូតុងខាងក្រោមដើម្បីមើលការណែនាំលម្អិតតាមផ្នែកនីមួយៗ៖</i>`;

  await ctx.editMessageText(helpMessage, { parse_mode: 'HTML', ...getHelpKeyboard() });
};
