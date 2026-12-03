import { Markup } from 'telegraf';
import {
  checkUserActiveSubscription,
  hasUsedFreeTrial,
} from '../../services/paymentService.js';

export const buildFreeTrialButton = (trialUsed) =>
  trialUsed
    ? Markup.button.callback('🔒 Free Trial បានបញ្ចប់ហើយ', 'btn_free_trial_ended')
    : Markup.button.callback('🎁 សាកល្បង VIP ឥតគិតថ្លៃ (1 ថ្ងៃ)', 'btn_free_trial');

const DEFAULT_ADMIN_USERNAME = 'users_your_baby';
const SERVICE_HOURS = '8:00 AM - 10:00 PM រៀងរាល់ថ្ងៃ';

/**
 * ទាញយកព័ត៌មាន Admin (username និង Telegram URL)
 * កាត់សញ្ញា @ ខាងមុខចេញ ប្រសិនបើមានកំណត់ក្នុង environment variable
 */
export const getAdminContactInfo = () => {
  const rawUsername = process.env.SUPPORT_ADMIN_USERNAME?.trim() || DEFAULT_ADMIN_USERNAME;
  const username = rawUsername.replace(/^@+/, '');
  const url = `https://t.me/${username}`;

  return { username, url };
};

/**
 * បង្កើតសារពិពណ៌នាសម្រាប់ប៊ូតុង 📞 ទាក់ទង Admin
 */
export const buildSupportMessage = () => {
  const { username, url } = getAdminContactInfo();

  return (
    `📞 <b>ទំនាក់ទំនង Admin (Customer Support)</b>\n\n` +
    `ប្រសិនបើអ្នកមានចម្ងល់ ត្រូវការជំនួយអំពីការជាវកញ្ចប់ VIP ការផ្ទៀងផ្ទាត់ការបង់ប្រាក់ ` +
    `ឬជួបបញ្ហាក្នុងការចូល VIP Channel សូមទាក់ទងមកកាន់ Admin ដោយផ្ទាល់៖\n\n` +
    `• 💬 <b>Telegram Admin:</b> @${username}\n` +
    `• 🔗 <b>តំណភ្ជាប់ផ្ទាល់:</b> ${url}\n` +
    `• ⏰ <b>ម៉ោងបម្រើសេវាកម្ម:</b> ${SERVICE_HOURS}\n\n` +
    `👉 <i>សូមចុចប៊ូតុងខាងក្រោមដើម្បីផ្ញើសារទៅកាន់ Admin ភ្លាមៗ៖</i>`
  );
};

/**
 * បង្កើត Inline Keyboard សម្រាប់ចុចឆាតផ្ទាល់ទៅកាន់ Admin
 */
export const getSupportKeyboard = ({ showFreeTrial = false, trialUsed = false } = {}) => {
  const { url } = getAdminContactInfo();
  const rows = [[Markup.button.url('💬 ឆាតទៅកាន់ Admin', url)]];
  if (showFreeTrial) {
    rows.push([buildFreeTrialButton(trialUsed)]);
  }
  return Markup.inlineKeyboard(rows);
};

/**
 * Handler សម្រាប់ប៊ូតុង [📞 ទាក់ទង Admin] និង inline button ទាក់ទង Admin
 * ដំណើរការបានទាំង Reply Keyboard (text) និង Inline Button (callbackQuery)
 */
export const contactAdminHandler = async (ctx) => {
  if (ctx.callbackQuery) {
    await ctx.answerCbQuery();
  }

  let showFreeTrial = false;
  let trialUsed = false;
  if (ctx.from?.id) {
    try {
      const [subStatus, trialStatus] = await Promise.all([
        checkUserActiveSubscription(ctx.from.id),
        hasUsedFreeTrial(ctx.from.id),
      ]);
      showFreeTrial = !subStatus?.hasAccess;
      trialUsed = Boolean(trialStatus?.used);
    } catch {
      showFreeTrial = false;
    }
  }

  await ctx.reply(buildSupportMessage(), {
    parse_mode: 'HTML',
    ...getSupportKeyboard({ showFreeTrial, trialUsed }),
  });
};
