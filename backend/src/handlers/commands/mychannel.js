import { Markup } from 'telegraf';
import {
  checkUserActiveSubscription,
  ensureNonVipRemovedFromVipChats,
} from '../../services/paymentService.js';
import {
  createOneTimeInviteLink,
  getFreeChannelLinks,
  SERVICE_CHANNEL_ID,
  FREE_CHANNEL_ID,
} from '../../services/channelService.js';
import { BASE_PRICES, formatUsdShort } from '../../config/pricing.js';

/**
 * Escape HTML special characters for Telegram HTML parse_mode
 */
export const escapeHtml = (value) => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

const DEFAULT_SERVICE_URL = SERVICE_CHANNEL_ID
  ? `https://t.me/c/${SERVICE_CHANNEL_ID.replace('-100', '')}`
  : null;
const DEFAULT_FREE_URL = FREE_CHANNEL_ID
  ? `https://t.me/c/${FREE_CHANNEL_ID.replace('-100', '')}`
  : null;

export const getFreeChannelButtonsRow = ({
  serviceUrl = DEFAULT_SERVICE_URL,
  freeUrl = DEFAULT_FREE_URL,
} = {}) => {
  const row = [];
  if (serviceUrl) row.push(Markup.button.url('🧾 NIKA Service (Free)', serviceUrl));
  if (freeUrl) row.push(Markup.button.url('🎬 NIKA Free (Free)', freeUrl));
  return row;
};

const ADMIN_BUTTON_ROW = [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')];

/**
 * បង្កើត Inline Keyboard សម្រាប់ User ដែលមិនទាន់មានសមាជិកភាព VIP
 * ជួរទី ១ ចុចទៅកាន់ទិញ VIP (btn_view_plans), ជួរទី ២ Channel ឥតគិតថ្លៃ, ជួរទី ៣ Admin
 */
export const getNotSubscribedKeyboard = (freeLinks = {}) => {
  const rows = [[Markup.button.callback('🚀 ចូលរួម VIP Channel ឥឡូវនេះ', 'btn_view_plans')]];
  const freeRow = getFreeChannelButtonsRow(freeLinks);
  if (freeRow.length > 0) rows.push(freeRow);
  rows.push(ADMIN_BUTTON_ROW);
  return Markup.inlineKeyboard(rows);
};

/**
 * បង្កើតសារណែនាំសម្រាប់ User ដែលមិនទាន់ Subscribe ឬកញ្ចប់ផុតកំណត់
 */
export const buildNotSubscribedMessage = (firstName = 'សមាជិក') => {
  const safeName = escapeHtml(firstName);

  return (
    `⚠️ <b>សួស្ដី ${safeName}! អ្នកមិនទាន់ជាសមាជិក VIP នៅឡើយទេ</b>\n\n` +
    `<blockquote>` +
    `💎 <b>សមាជិកភាព:</b> ⚪ Free User (ឬកញ្ចប់បានផុតកំណត់)\n` +
    `🛒 <b>កញ្ចប់ទី ១:</b> 🌟 VIP Monthly (${formatUsdShort(BASE_PRICES.MONTHLY)} / ខែ)\n` +
    `🛒 <b>កញ្ចប់ទី ២:</b> 👑 VIP Lifetime (${formatUsdShort(BASE_PRICES.LIFETIME)} មួយជីវិត)\n` +
    `🎁 <b>Channel ឥតគិតថ្លៃ:</b> អាចចូល NIKA Service & NIKA Free បានភ្លាមៗ` +
    `</blockquote>\n\n` +
    `👉 <b>ចុចប៊ូតុង "🚀 ចូលរួម VIP Channel ឥឡូវនេះ" ដើម្បីជាវកញ្ចប់ VIP៖</b>`
  );
};

/**
 * បង្កើតសារ និង Inline Keyboard សម្រាប់សមាជិក VIP (ប្រើរួមគ្នារវាង /start និង /mychannel)
 */
export const buildVipChannelWelcomeCard = ({
  firstName = 'សមាជិក',
  subStatus = {},
  inviteLink,
  freeLinks = {},
}) => {
  const safeName = escapeHtml(firstName);
  const expDate = subStatus.expireDate
    ? new Date(subStatus.expireDate).toLocaleDateString('km-KH')
    : 'N/A';
  const expDateTime = subStatus.expireDate
    ? new Date(subStatus.expireDate).toLocaleString('km-KH')
    : 'N/A';

  const membershipBlock =
    subStatus.planType === 'LIFETIME'
      ? `💎 <b>សមាជិកភាព:</b> 👑 VIP Lifetime (មួយជីវិត)\n`
      : subStatus.planType === 'TRIAL'
        ? `💎 <b>សមាជិកភាព:</b> 🎁 VIP Free Trial (១ ថ្ងៃ)\n⏳ <b>ផុតកំណត់នៅ:</b> ${expDateTime}\n`
        : `💎 <b>សមាជិកភាព:</b> 🌟 VIP Monthly\n⏳ <b>ផុតកំណត់នៅ:</b> ${expDate}\n`;

  const text =
    `🎉 <b>សួស្ដី ${safeName}! សូមស្វាគមន៍មកកាន់ Channel VIP 🎁</b>\n\n` +
    `<blockquote>` +
    membershipBlock +
    `🔒 <b>សុវត្ថិភាព:</b> ប្រើបានសម្រាប់តែអ្នក ១ នាក់គត់\n` +
    `⏳ <b>សុពលភាព:</b> រយៈពេល ២៤ ម៉ោង\n` +
    `⚡ <b>Channel Protection:</b> នាំចូល Channel ថ្មីដោយស្វ័យប្រវត្តិ` +
    `</blockquote>\n\n` +
    (inviteLink
      ? `👉 <b>សូមចុចប៊ូតុងខាងក្រោមដើម្បីចូលរួមឥឡូវនេះ៖</b>`
      : `⚠️ <i>មិនទាន់អាចបង្កើត Link ចូល VIP Channel បានទេ — សូមទាក់ទង Admin។</i>`);

  const rows = inviteLink ? [[Markup.button.url('🚀 ចូលរួម VIP Channel ឥឡូវនេះ', inviteLink)]] : [];
  const freeRow = getFreeChannelButtonsRow(freeLinks);
  if (freeRow.length > 0) rows.push(freeRow);
  rows.push(ADMIN_BUTTON_ROW);

  return {
    text,
    extra: {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard(rows),
    },
  };
};

/**
 * បង្កើត Handler សម្រាប់ /mychannel, [📢 ចូល VIP Channel] និង btn_my_channel
 * អនុញ្ញាតឱ្យ inject dependencies សម្រាប់ unit testing
 */
export const createMyChannelHandler = ({
  checkSubscription = checkUserActiveSubscription,
  createInviteLink = createOneTimeInviteLink,
  fetchFreeChannelLinks = getFreeChannelLinks,
  ensureNonVipRemoved = ensureNonVipRemovedFromVipChats,
} = {}) => {
  return async (ctx) => {
    if (ctx.callbackQuery) {
      await ctx.answerCbQuery();
    }

    const telegramId = ctx.from?.id;
    const firstName = ctx.from?.first_name || 'សមាជិក';

    const subStatus = await checkSubscription(telegramId);

    if (!subStatus.hasAccess) {
      if (telegramId) {
        ensureNonVipRemoved(telegramId).catch(() => {});
      }
      const freeLinks = await fetchFreeChannelLinks().catch(() => ({}));
      return ctx.reply(buildNotSubscribedMessage(firstName), {
        parse_mode: 'HTML',
        ...getNotSubscribedKeyboard(freeLinks),
      });
    }

    // ប្រសិនបើមានសិទ្ធិ បង្កើត One-Time Invite Link ថ្មី និងទាញ link channel ឥតគិតថ្លៃព្រមគ្នា
    const [linkResult, freeLinks] = await Promise.all([
      createInviteLink({
        telegramId,
        name: firstName,
        expireHours: 24,
      }),
      fetchFreeChannelLinks().catch(() => ({})),
    ]);

    const card = buildVipChannelWelcomeCard({
      firstName,
      subStatus,
      inviteLink: linkResult.inviteLink,
      freeLinks,
    });

    return ctx.reply(card.text, card.extra);
  };
};

/**
 * Handle /mychannel command និងប៊ូតុង 📢 ចូល VIP Channel
 * ផ្ដល់ One-Time Invite Link ថ្មីសម្រាប់សមាជិក VIP ឬបង្ហាញជម្រើសជាវកញ្ចប់សម្រាប់ User ថ្មី
 */
export const myChannelCommandHandler = createMyChannelHandler();
