import { findOrCreateUser } from '../../services/userService.js';

/**
 * ជំនួយការ Escape អក្សរពិសេសសម្រាប់ HTML
 */
const escapeHtml = (text) => {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

/**
 * Handle /profile command
 * បង្ហាញព័ត៌មានគណនីរបស់អ្នកប្រើប្រាស់
 */
export const profileCommandHandler = async (ctx) => {
  // ធ្វើបច្ចុប្បន្នភាព និងទាញយកទិន្នន័យពី Database
  const { user } = await findOrCreateUser(ctx.from);

  if (!user) {
    await ctx.reply('⚠️ មិនអាចទាញយកព័ត៌មាន Profile បានទេនៅពេលនេះ។ សូមព្យាយាមម្តងទៀត!');
    return;
  }

  const createdAt = new Date(user.createdAt).toLocaleDateString('km-KH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // ឈ្មោះដែល User ប្រើលើ Telegram
  const fullName = user.name || 'Telegram User';

  // ពិនិត្យមើល Username
  const currentUsername = ctx.from?.username || user.username;
  const usernameDisplay = currentUsername 
    ? `@${escapeHtml(currentUsername)}` 
    : 'មិនមាន (សូមចូលទៅកាន់ Telegram Settings ដើម្បីកំណត់ Username)';

  const profileMessage =
    `👤 <b>ព័ត៌មានគណនីរបស់អ្នក (Your Profile):</b>\n\n` +
    `🆔 <b>Telegram ID:</b> <code>${escapeHtml(user.telegramId)}</code>\n` +
    `👤 <b>ឈ្មោះ:</b> ${escapeHtml(fullName)}\n` +
    `🔖 <b>Username:</b> ${usernameDisplay}\n` +
    `📅 <b>ថ្ងៃចូលរួមដំបូង:</b> ${createdAt}\n` +
    `⚡ <b>ស្ថានភាព:</b> សកម្ម (Active Member)\n\n` +
    `💾 <i>ទិន្នន័យត្រូវបានរក្សាទុកដោយសុវត្ថិភាព</i>`;

  await ctx.replyWithHTML(profileMessage);
};
