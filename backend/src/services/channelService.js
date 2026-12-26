/**
 * Channel service facade — រក្សាទុក receipt/masking helpers និង re-export API ទាំងអស់ពី
 * `channelState.js`, `channelRecovery.js`, និង `videoPosting.js` ដើម្បីកុំបំបែក importers ចាស់។
 */
import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { logger } from '../utils/logger.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { getActiveServiceChannelId } from './channelState.js';
import { getFreeChannelLinks } from './channelRecovery.js';
import { escapeHtml, maskText } from '../domain/channel/masking.js';
import { BASE_PRICES, formatUsdShort } from '../config/pricing.js';

export {
  FREE_CHANNEL_ID,
  SERVICE_CHANNEL_ID,
  STORAGE_CHANNEL_ID,
  clearChannelCaches,
  clearChatLookupFailure,
  getActiveBackupChannelId,
  getActiveChannelId,
  getActiveFreeChannelId,
  getActiveServiceChannelId,
  getActiveStorageChannelId,
  getChannelDiscussionId,
  isChatLookupFailing,
  markChatLookupFailure,
  setActiveBackupChannelId,
  setActiveChannelId,
  setActiveFreeChannelId,
  setActiveServiceChannelId,
  setActiveStorageChannelId,
  setChannelDiscussionId,
} from './channelState.js';

export {
  checkAllChannelsHealth,
  createOneTimeInviteLink,
  getFreeChannelLinks,
  getPublicChannelLink,
  loadActiveChannelsFromDb,
  migrateSubscribersToNewChannel,
  recoverChannelByRole,
  seedDefaultChannelsIfEmpty,
  sendInviteLinkToUser,
} from './channelRecovery.js';

export {
  VIDEO_TARGET_ROLES,
  buildFreeChannelActionKeyboard,
  buildFreeChannelCaptionLinks,
  buildVideoCaption,
  collectEpisodeCommentPosts,
  computeVideoChannelCoverage,
  deleteTelegramEpisodeComments,
  deleteTelegramVideoPosts,
  getActiveVideoTargetChannels,
  getChannelSyncProgress,
  parseMediaInput,
  postVideoToFreeChannel,
  postVideoToTargets,
  repostMissingVideosToChannel,
  repostVideoToMissingChannels,
  updateTelegramVideoPosts,
  verifyAndCleanSentPosts,
} from './videoPosting.js';

export { maskText };

const formatPlanLabel = (planType) => {
  if (planType === 'LIFETIME') return `👑 VIP Lifetime (${formatUsdShort(BASE_PRICES.LIFETIME)})`;
  if (planType === 'TRIAL') return '🎁 VIP Free Trial (24h)';
  return `🌟 VIP Monthly (${formatUsdShort(BASE_PRICES.MONTHLY)})`;
};

let cachedReceiptBotUsername = process.env.BOT_USERNAME?.replace(/^@/, '').trim() || null;

const resolveReceiptLinks = async (telegram = bot.telegram) => {
  if (!cachedReceiptBotUsername) {
    if (bot?.botInfo?.username) {
      cachedReceiptBotUsername = bot.botInfo.username;
    } else if (typeof telegram?.getMe === 'function') {
      const me = await telegram.getMe().catch(() => null);
      if (me?.username) cachedReceiptBotUsername = me.username;
    }
  }
  const username = cachedReceiptBotUsername || 'nika_plus_bot';
  const botUrl = `https://t.me/${username}?start=buy_vip`;
  const { serviceUrl, freeUrl } = await getFreeChannelLinks(telegram).catch(() => ({}));
  return { botUrl, serviceUrl: serviceUrl || null, freeUrl: freeUrl || null };
};

/**
 * បង្កើតសារវិក្កយបត្រ (Receipt) បែបសាមញ្ញសម្រាប់ Channel NIKA sevice
 */
export const buildServiceReceiptMessage = ({ user, payment, orderId }) => {
  const maskedName = escapeHtml(maskText(user?.name || 'User', 2, 0));
  const maskedUsername = user?.username ? `@${escapeHtml(maskText(user.username, 2, 0))}` : 'មិនមាន';
  const maskedTgId = escapeHtml(maskText(user?.telegramId || '', 3, 2));
  const planLabel = formatPlanLabel(payment?.planType);
  const amount = Number(payment?.amount ?? (payment?.planType === 'LIFETIME' ? 5 : 1)).toFixed(2);
  const paidDate = new Date(payment?.paidAt || Date.now()).toLocaleString('km-KH');

  return (
    `🧾 <b>វិក្កយបត្របង់ប្រាក់ថ្មី (VIP Receipt) ✅</b>\n\n` +
    `👤 <b>អតិថិជន:</b> ${maskedName}\n` +
    `🔖 <b>Username:</b> ${maskedUsername}\n` +
    `🆔 <b>Telegram ID:</b> <code>${maskedTgId}</code>\n` +
    `📦 <b>កញ្ចប់:</b> ${planLabel}\n` +
    `💲 <b>តម្លៃ:</b> $${amount} USD\n` +
    `🔢 <b>Order ID:</b> <code>${escapeHtml(orderId || payment?.orderId || 'N/A')}</code>\n` +
    `⏰ <b>កាលបរិច្ឆេទ:</b> ${paidDate}\n` +
    `⚡ <b>ស្ថានភាព:</b> ✅ PAID (Verified)`
  );
};

/**
 * បង្កើតសារវិក្កយបត្រផ្លូវការបែបសាមញ្ញសម្រាប់ផ្ញើជូន User ផ្ទាល់ក្នុង Bot DM
 */
export const buildUserReceiptMessage = ({ user, payment, subscription, orderId }) => {
  const safeName = escapeHtml(user?.name || 'សមាជិក');
  const planLabel = formatPlanLabel(payment?.planType);
  const amount = Number(payment?.amount ?? (payment?.planType === 'LIFETIME' ? 15 : 4)).toFixed(2);
  const paidDate = new Date(payment?.paidAt || Date.now()).toLocaleString('km-KH');
  const resolvedOrderId = escapeHtml(orderId || payment?.orderId || 'N/A');
  const txRef = payment?.transactionRef ? escapeHtml(payment.transactionRef) : null;
  const expireLine = subscription?.expireDate
    ? `\n📅 <b>ផុតកំណត់:</b> ${new Date(subscription.expireDate).toLocaleDateString('km-KH')}`
    : payment?.planType === 'LIFETIME'
      ? `\n📅 <b>សុពលភាព:</b> ♾️ ប្រើបានមួយជីវិត`
      : '';

  return (
    `🎉 <b>អបអរសាទរ! ការទូទាត់ប្រាក់ទទួលបានជោគជ័យ 🎁</b>\n\n` +
    `🧾 <b>វិក្កយបត្របង់ប្រាក់ផ្លូវការ (Official Receipt) ✅</b>\n` +
    `👤 <b>អតិថិជន:</b> ${safeName}\n` +
    `📦 <b>កញ្ចប់:</b> ${planLabel}\n` +
    `💲 <b>ចំនួនទឹកប្រាក់:</b> $${amount} USD\n` +
    `🔢 <b>Order ID:</b> <code>${resolvedOrderId}</code>` +
    (txRef ? `\n🔖 <b>Transaction Ref:</b> <code>${txRef}</code>` : '') +
    `\n⏰ <b>កាលបរិច្ឆេទបង់ប្រាក់:</b> ${paidDate}` +
    `${expireLine}\n` +
    `⚡ <b>ស្ថានភាព:</b> ✅ PAID\n\n` +
    `🔒 <b>សុវត្ថិភាព:</b> តំណភ្ជាប់ប្រើបានសម្រាប់តែអ្នក ១ នាក់គត់ (សុពលភាព ២៤ ម៉ោង)\n` +
    `⚡ <b>ការធានា:</b> អាចចូល Channel ថ្មីបានរហូតតាម /mychannel`
  );
};

/**
 * ផ្ញើវិក្កយបត្រទៅ Channel NIKA sevice (-1005971383525) ក្រោយពេលបង់ប្រាក់ជោគជ័យ
 */
export const sendPaymentReceiptToServiceChannel = async (
  { user, payment, orderId },
  telegram = bot.telegram,
  channelId = getActiveServiceChannelId()
) => {
  if (!channelId) {
    logger.warn('SERVICE_CHANNEL_ID is not configured — skipping receipt');
    return { success: false, error: 'Service Channel ID not configured' };
  }

  try {
    const message = buildServiceReceiptMessage({ user, payment, orderId });
    const { botUrl, freeUrl } = await resolveReceiptLinks(telegram);
    const row = [Markup.button.url('🤖 បើក Bot / ទិញ VIP', botUrl)];
    if (freeUrl) {
      row.push(Markup.button.url('🎬 ចូល Free Channel', freeUrl));
    }
    const keyboard = Markup.inlineKeyboard([row]);

    await withTelegramRetry(() =>
      telegram.sendMessage(channelId, message, { parse_mode: 'HTML', ...keyboard })
    );
    return { success: true };
  } catch (error) {
    logger.warn({ channelId, error: error.message }, 'Could not send receipt to service channel {channelId}:');
    return { success: false, error: error.message };
  }
};

/**
 * ផ្ញើវិក្កយបត្រផ្លូវការជូន User ផ្ទាល់ក្នុង Bot DM ក្រោយពេលបង់ប្រាក់ជោគជ័យ
 */
export const sendPaymentReceiptToUser = async (
  { user, payment, subscription, orderId, inviteLink = null },
  telegram = bot.telegram
) => {
  if (!user?.telegramId) {
    return { success: false, error: 'User telegramId not found' };
  }

  try {
    const message = buildUserReceiptMessage({ user, payment, subscription, orderId });
    const { serviceUrl, freeUrl } = await resolveReceiptLinks(telegram);
    const resolvedInviteLink = inviteLink || payment?.inviteLink || null;

    const bottomRow = [];
    if (serviceUrl) {
      bottomRow.push(Markup.button.url('🧾 NIKA Service (Free)', serviceUrl));
    }
    if (freeUrl) {
      bottomRow.push(Markup.button.url('🎬 ចូល Free Channel', freeUrl));
    }

    const rows = [];
    if (resolvedInviteLink) {
      rows.push([Markup.button.url('🚀 ចូលរួម VIP Channel ឥឡូវនេះ', resolvedInviteLink)]);
    }
    rows.push([Markup.button.callback('ℹ️ ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព', 'btn_check_sub')]);
    if (bottomRow.length > 0) rows.push(bottomRow);

    const extraMarkup = Markup.inlineKeyboard(rows);
    await withTelegramRetry(() =>
      telegram.sendMessage(user.telegramId, message, { parse_mode: 'HTML', ...extraMarkup })
    );
    return { success: true };
  } catch (error) {
    logger.warn({ telegramId: user.telegramId, error: error.message }, 'Could not send receipt to user {telegramId}:');
    return { success: false, error: error.message };
  }
};
