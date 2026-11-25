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
      `⚠️ <b>សួស្ដី ${firstName}!</b>\n\n` +
      `អ្នកមិនទាន់មានសមាជិកភាព VIP សកម្មនៅឡើយទេ (ឬកញ្ចប់របស់អ្នកបានផុតកំណត់)។\n\n` +
      `<blockquote>` +
      `🛒 <b>កញ្ចប់ទី ១:</b> 🌟 VIP Monthly ($1 / ខែ)\n` +
      `🛒 <b>កញ្ចប់ទី ២:</b> 👑 VIP Lifetime ($5 មួយជីវិត)` +
      `</blockquote>\n\n` +
      `👉 <b>សូមចុចប៊ូតុងខាងក្រោមដើម្បីជាវកញ្ចប់ VIP៖</b>`;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback('🛒 ជាវកញ្ចប់ VIP ឥឡូវនេះ', 'btn_view_plans')],
    ]);

    return ctx.reply(message, {
      parse_mode: 'HTML',
      ...keyboard,
    });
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
    `🎉 <b>សួស្ដី ${firstName}! សូមស្វាគមន៍មកកាន់ Channel VIP 🎁</b>\n\n` +
    `<blockquote>` +
    `👑 <b>ស្ថានភាព:</b> ${planText}\n` +
    `🔒 <b>សុវត្ថិភាព:</b> ប្រើបានសម្រាប់តែអ្នក ១ នាក់គត់\n` +
    `⏳ <b>សុពលភាព:</b> រយៈពេល ២៤ ម៉ោង\n` +
    `⚡ <b>Channel Protection:</b> នាំចូល Channel ថ្មីដោយស្វ័យប្រវត្តិតាម Database` +
    `</blockquote>\n\n` +
    `👉 <b>សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួមឥឡូវនេះ៖</b>`;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.url('🚀 ចូលរួម VIP Channel ឥឡូវនេះ', linkResult.inviteLink)],
  ]);

  await ctx.reply(successMessage, {
    parse_mode: 'HTML',
    ...keyboard,
  });
};
