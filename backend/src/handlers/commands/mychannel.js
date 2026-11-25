import { Markup } from 'telegraf';
import { checkUserActiveSubscription } from '../../services/paymentService.js';
import { createOneTimeInviteLink } from '../../services/channelService.js';

/**
 * Handle /mychannel command
 * ផ្ដល់ One-Time Invite Link ថ្មីសម្រាប់សមាជិក VIP (ដោះស្រាយបញ្ហាពេល Channel ចាស់ខូច)
 */
export const myChannelCommandHandler = async (ctx) => {
  const telegramId = ctx.from?.id;
  const firstName = ctx.from?.first_name || 'សមាជិក';

  const subStatus = await checkUserActiveSubscription(telegramId);

  if (!subStatus.hasAccess) {
    const message =
      `⚠️ **សួស្ដី ${firstName}!**\n\n` +
      `អ្នកមិនទាន់មានសមាជិកភាព VIP សកម្មនៅឡើយទេ (ឬកញ្ចប់របស់អ្នកបានផុតកំណត់)។\n\n` +
      `🌟 **កញ្ចប់សេវាកម្មដែលមាន៖**\n` +
      `• 1️⃣ **VIP Monthly:** $1.00 / ខែ\n` +
      `• 2️⃣ **VIP Lifetime:** $5.00 មួយជីវិត\n\n` +
      `👉 សូមចុចប៊ូតុងខាងក្រោមដើម្បីជាវកញ្ចប់ VIP៖`;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback('💳 ជាវកញ្ចប់ VIP ឥឡូវនេះ', 'btn_view_plans')],
    ]);

    return ctx.replyWithMarkdown(message, keyboard);
  }

  // ប្រសិនបើមានសិទ្ធិ បង្កើត One-Time Invite Link ថ្មី
  const linkResult = await createOneTimeInviteLink({
    telegramId,
    name: firstName,
    expireHours: 24,
  });

  const planText = subStatus.planType === 'LIFETIME'
    ? '👑 VIP Lifetime (មួយជីវិត)'
    : `🌟 VIP Monthly (ផុតកំណត់៖ ${subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleDateString('km-KH') : 'N/A'})`;

  const successMessage =
    `🎉 **សួស្ដី ${firstName}!**\n\n` +
    `អ្នកជាសមាជិក៖ **${planText}**\n\n` +
    `🔗 **នេះជា One-Time Invite Link ថ្មីរបស់អ្នក៖**\n` +
    `• តំណភ្ជាប់នេះប្រើបានសម្រាប់តែអ្នក **១ នាក់ប៉ុណ្ណោះ**\n` +
    `• មានសុពលភាពរយៈពេល **២៤ ម៉ោង**\n` +
    `• ប្រសិនបើ Channel ចាស់ជួបបញ្ហា លីងនេះនឹងនាំអ្នកចូល Channel ថ្មីដោយស្វ័យប្រវត្តិ។\n\n` +
    `👉 សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូល Channel៖`;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.url('🚀 ចូលរួម VIP Channel ឥឡូវនេះ', linkResult.inviteLink)],
  ]);

  await ctx.replyWithMarkdown(successMessage, keyboard);
};
