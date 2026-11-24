import { Markup } from 'telegraf';

/**
 * Handle /video_thumbnail command
 * មុខងារទាញយកព័ត៌មាន Video, Thumbnail និង Description
 */
export const videoThumbnailCommandHandler = async (ctx) => {
  const message =
    `🎬 **ព័ត៌មាន Video, Thumbnail និង Description:**\n\n` +
    `សូមផ្ញើ Link វីដេអូ (YouTube, TikTok, Facebook) ចូលមកទីនេះ ដើម្បីឱ្យ Bot ទាញយក៖\n` +
    `• 📌 **ព័ត៌មានវីដេអូ:** ចំណងជើង, រយៈពេល, ចំនួន Views\n` +
    `• 🖼️ **Thumbnail:** រូបភាពក្របមុខវីដេអូកម្រិតច្បាស់ (HD/4K)\n` +
    `• 📝 **Description:** អត្ថបទពិពណ៌នាលម្អិតនៃវីដេអូនោះ\n\n` +
    `👉 *សាកល្បងឥឡូវនេះ៖ ចម្លង Link វីដេអូណាមួយ រួចផ្ញើចូលទីនេះ!*`;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('📹 របៀបទាញយកពី YouTube', 'btn_thumb_yt')],
    [Markup.button.callback('❓ ជំនួយបន្ថែម', 'btn_thumb_help')]
  ]);

  await ctx.replyWithMarkdown(message, keyboard);
};

export const videoThumbnailButtonHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply(
    `📌 **ការណែនាំ៖**\n` +
    `គ្រាន់តែផ្ញើ Link វីដេអូចូល Chat នេះ Bot នឹងផ្ដល់ជូន Thumbnail ច្បាស់បំផុត រួមជាមួយព័ត៌មាន និង Description ភ្លាមៗ!`
  );
};
