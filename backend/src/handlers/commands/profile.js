import { Markup } from 'telegraf';
import { findOrCreateUser } from '../../services/userService.js';
import { checkUserActiveSubscription } from '../../services/paymentService.js';

const escapeHtml = (text) => {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

/**
 * Handle /profile command
 * បង្ហាញព័ត៌មានគណនី និងស្ថានភាព VIP Subscription
 */
export const profileCommandHandler = async (ctx) => {
  const { user } = await findOrCreateUser(ctx.from);

  if (!user) {
    await ctx.reply('⚠️ មិនអាចទាញយកព័ត៌មាន Profile បានទេនៅពេលនេះ។ សូមព្យាយាមម្តងទៀត!');
    return;
  }

  const subStatus = await checkUserActiveSubscription(ctx.from?.id);

  const createdAt = new Date(user.createdAt).toLocaleDateString('km-KH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const fullName = user.name || 'Telegram User';
  const currentUsername = ctx.from?.username || user.username;
  const usernameDisplay = currentUsername 
    ? `@${escapeHtml(currentUsername)}` 
    : 'មិនមាន';

  let vipDisplay = '⚪ <b>Free User</b> (មិនទាន់មានកញ្ចប់ VIP)';
  let keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🌟 ជាវកញ្ចប់ VIP ($1 / $5)', 'btn_view_plans')],
  ]);

  if (subStatus.hasAccess) {
    if (subStatus.planType === 'LIFETIME') {
      vipDisplay = '👑 <b>VIP Lifetime</b> (សមាជិកមួយជីវិត - គ្មានថ្ងៃផុតកំណត់)';
    } else {
      const expDate = subStatus.expireDate ? new Date(subStatus.expireDate).toLocaleDateString('km-KH') : 'N/A';
      vipDisplay = `🌟 <b>VIP Monthly</b> (ផុតកំណត់នៅ៖ ${expDate})`;
    }
    keyboard = Markup.inlineKeyboard([
      [Markup.button.callback('📢 ចូល VIP Channel របស់ខ្ញុំ', 'btn_my_channel')],
    ]);
  }

  const profileMessage =
    `👤 <b>ព័ត៌មានគណនីរបស់អ្នក (Your Profile):</b>\n\n` +
    `🆔 <b>Telegram ID:</b> <code>${escapeHtml(user.telegramId)}</code>\n` +
    `👤 <b>ឈ្មោះ:</b> ${escapeHtml(fullName)}\n` +
    `🔖 <b>Username:</b> ${usernameDisplay}\n` +
    `📅 <b>ថ្ងៃចុះឈ្មោះ:</b> ${createdAt}\n` +
    `💎 <b>ស្ថានភាពសមាជិកភាព:</b> ${vipDisplay}\n\n` +
    `💾 <i>ទិន្នន័យត្រូវបានរក្សាទុកក្នុង PostgreSQL ដោយសុវត្ថិភាព</i>`;

  await ctx.replyWithHTML(profileMessage, keyboard);
};
