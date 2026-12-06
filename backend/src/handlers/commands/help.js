import { Markup } from 'telegraf';
import { getAdminContactInfo } from './support.js';
import { BASE_PRICES, formatUsdShort } from '../../config/pricing.js';
import { getEffectivePricingForUser } from '../../services/promotionService.js';

const BACK_BUTTON_ROW = [Markup.button.callback('🔙 ត្រឡប់ទៅម៉ឺនុយជំនួយ', 'help_back')];

/**
 * Keyboard សម្រាប់ផ្ទាំងមគ្គុទ្ទេសក៍ /help
 */
export const getHelpKeyboard = () => {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('📢 ជំនួយ VIP Channel', 'help_channel'),
      Markup.button.callback('💳 ជំនួយការបង់ប្រាក់', 'help_pay'),
    ],
    [
      Markup.button.callback('🖼️ Video Thumbnail', 'help_thumb'),
      Markup.button.callback('👤 របៀបមើល Profile', 'help_profile'),
    ],
    [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'help_support')],
  ]);
};

/**
 * បង្កើតខ្លឹមសារម៉ឺនុយមេ /help (ប្រើរួមគ្នារវាង helpCommandHandler និង helpBackHandler)
 */
export const buildMainHelpMessage = () => {
  const mPrice = formatUsdShort(BASE_PRICES.MONTHLY);
  const lPrice = formatUsdShort(BASE_PRICES.LIFETIME);
  return (
    `📖 <b>មជ្ឈមណ្ឌលជំនួយ និងការណែនាំ (Help Center)</b>\n\n` +
    `សូមស្វាគមន៍មកកាន់មគ្គុទ្ទេសក៍ប្រើប្រាស់ Bot! ខាងក្រោមនេះជាបញ្ជី Commands សំខាន់ៗ៖\n\n` +
    `<blockquote>` +
    `🚀 /start - ចាប់ផ្ដើម និងមើលស្ថានភាពគណនី\n` +
    `📢 /join_channel - ទទួល Link ចូល VIP Channel\n` +
    `💳 /buy_channel - ជាវកញ្ចប់ VIP (${mPrice}/ខែ ឬ ${lPrice}/មួយជីវិត)\n` +
    `👤 /profile - មើលព័ត៌មានគណនី និងថ្ងៃផុតកំណត់\n` +
    `🖼️ /video_thumbnail - ទាញយក Thumbnail & ព័ត៌មានវីដេអូ\n` +
    `📤 /share - ចែករំលែក Bot ទៅមិត្តភក្តិ\n` +
    `📖 /help - បង្ហាញមជ្ឈមណ្ឌលជំនួយ\n` +
    `📞 /admin - ទំនាក់ទំនង Admin (Customer Support)` +
    `</blockquote>\n\n` +
    `👉 <i>សូមចុចប៊ូតុងខាងក្រោមដើម្បីមើលការណែនាំលម្អិតតាមផ្នែកនីមួយៗ៖</i>`
  );
};

const editSubHelpPage = async (ctx, message, extraRows = []) => {
  await ctx.answerCbQuery();
  const keyboard = Markup.inlineKeyboard([...extraRows, BACK_BUTTON_ROW]);
  await ctx.editMessageText(message, { parse_mode: 'HTML', ...keyboard });
};

/**
 * Handle /help command និងប៊ូតុង 📖 ការណែនាំ (Help)
 */
export const helpCommandHandler = async (ctx) => {
  await ctx.replyWithHTML(buildMainHelpMessage(), getHelpKeyboard());
};

/**
 * ១. ជំនួយ VIP Channel (/mychannel)
 */
export const helpChannelHandler = async (ctx) => {
  const pricing = await getEffectivePricingForUser(ctx.from?.id).catch(() => null);
  const mPrice = formatUsdShort(pricing?.monthly?.effectivePrice ?? BASE_PRICES.MONTHLY);
  const lPrice = formatUsdShort(pricing?.lifetime?.effectivePrice ?? BASE_PRICES.LIFETIME);
  const message =
    `📢 <b>ការណែនាំអំពី VIP Channel:</b>\n\n` +
    `<blockquote>` +
    `1️⃣ ចុចប៊ូតុង <b>📢 VIP Channel</b> ឬវាយ /join_channel\n` +
    `2️⃣ ប្រសិនបើអ្នកមាន VIP សកម្ម Bot នឹងបង្កើត <b>One-Time Invite Link</b> ថ្មីជូនភ្លាម\n` +
    `3️⃣ Link ប្រើបានសម្រាប់តែអ្នក ១ នាក់គត់ និងមានសុពលភាព ២៤ ម៉ោង\n` +
    `4️⃣ បើមិនទាន់ជាវ VIP អ្នកអាចចុចជាវកញ្ចប់ ${mPrice}/ខែ ឬ ${lPrice}/មួយជីវិត ផ្ទាល់ពីទីនោះបាន` +
    `</blockquote>`;

  await editSubHelpPage(ctx, message);
};

/**
 * ២. ជំនួយការបង់ប្រាក់ (KHQR ស្វ័យប្រវត្តិ)
 */
export const helpPayHandler = async (ctx) => {
  const pricing = await getEffectivePricingForUser(ctx.from?.id).catch(() => null);
  const mPrice = formatUsdShort(pricing?.monthly?.effectivePrice ?? BASE_PRICES.MONTHLY);
  const lPrice = formatUsdShort(pricing?.lifetime?.effectivePrice ?? BASE_PRICES.LIFETIME);
  const message =
    `💳 <b>ការណែនាំអំពីការបង់ប្រាក់ (KHQR ស្វ័យប្រវត្តិ):</b>\n\n` +
    `<blockquote>` +
    `1️⃣ ចុចប៊ូតុង <b>💳 Buy VIP</b> ឬវាយ /buy_channel\n` +
    `2️⃣ ជ្រើសរើសកញ្ចប់ 🌟 VIP 1 ខែ (<b>${mPrice}</b>) ឬ 👑 មួយជីវិត (<b>${lPrice}</b>)\n` +
    `3️⃣ ស្កេន QR Code តាម App ធនាគារ (ABA, Bakong, ACLEDA...)\n` +
    `4️⃣ បង់រួចរាល់ ចុចប៊ូតុង <b>🔄 ខ្ញុំបានបង់ប្រាក់រួចរាល់</b> ដើម្បីទទួល Invite Link ភ្លាមៗ!\n` +
    `💡 <i>បើមាន VIP ១ ខែស្រាប់ ការទិញបន្ថែមនឹងបូកសុពលភាព +៣០ ថ្ងៃទៀត។</i>` +
    `</blockquote>`;

  await editSubHelpPage(ctx, message, [
    [Markup.button.callback(`🛒 មើលកញ្ចប់ VIP (${mPrice} / ${lPrice})`, 'btn_view_plans')],
  ]);
};

/**
 * ៣. ជំនួយ Video Thumbnail
 */
export const helpThumbHandler = async (ctx) => {
  const message =
    `🖼️ <b>ការណែនាំអំពីសេវាកម្ម Video Thumbnail:</b>\n\n` +
    `<blockquote>` +
    `1️⃣ វាយ Command /video_thumbnail ឬចម្លង Link វីដេអូ\n` +
    `2️⃣ ផ្ញើ Link (YouTube, TikTok, Facebook) ចូលក្នុង Chat នេះ\n` +
    `3️⃣ Bot នឹងទាញយក Thumbnail កម្រិតច្បាស់ (HD), ចំណងជើង និង Description ជូនអ្នក` +
    `</blockquote>\n\n` +
    `💡 <i>ងាយស្រួល រហ័ស និងមិនគិតថ្លៃសម្រាប់ការសាកល្បង!</i>`;

  await editSubHelpPage(ctx, message);
};

/**
 * ៤. ជំនួយ Profile
 */
export const helpProfileHandler = async (ctx) => {
  const message =
    `👤 <b>ការណែនាំអំពី Profile:</b>\n\n` +
    `<blockquote>` +
    `• ចុចប៊ូតុង <b>👤 Profile</b> ឬវាយ /profile\n` +
    `• Bot នឹងបង្ហាញ Telegram ID, ឈ្មោះ, Username, ថ្ងៃចុះឈ្មោះ, ប្រភេទសមាជិកភាព និងថ្ងៃផុតកំណត់\n` +
    `• ទិន្នន័យត្រូវបាន Update ស្វ័យប្រវត្តិរាល់ពេលអ្នកប្ដូរឈ្មោះលើ Telegram` +
    `</blockquote>`;

  await editSubHelpPage(ctx, message);
};

/**
 * ៥. ទំនាក់ទំនង Admin (Customer Support)
 */
export const helpSupportHandler = async (ctx) => {
  const { username, url } = getAdminContactInfo();

  const message =
    `📞 <b>ទំនាក់ទំនង Admin (Customer Support):</b>\n\n` +
    `ប្រសិនបើអ្នកមានចម្ងល់ បញ្ហាបង់ប្រាក់ ឬត្រូវការជំនួយអំពី VIP Channel៖\n\n` +
    `<blockquote>` +
    `• 💬 <b>Telegram Admin:</b> @${username}\n` +
    `• 🔗 <b>តំណភ្ជាប់ផ្ទាល់:</b> ${url}\n` +
    `• ⏰ <b>ម៉ោងបម្រើសេវាកម្ម:</b> 8:00 AM - 10:00 PM រៀងរាល់ថ្ងៃ` +
    `</blockquote>`;

  await editSubHelpPage(ctx, message, [
    [Markup.button.url('💬 ឆាតទៅកាន់ Admin', url)],
  ]);
};

/**
 * ៦. ត្រឡប់ទៅម៉ឺនុយជំនួយមេ
 */
export const helpBackHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText(buildMainHelpMessage(), {
    parse_mode: 'HTML',
    ...getHelpKeyboard(),
  });
};
