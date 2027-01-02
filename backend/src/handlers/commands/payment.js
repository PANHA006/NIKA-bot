import { Markup } from 'telegraf';
import { buildFreeTrialButton, contactAdminHandler } from './support.js';
import { prisma } from '../../database/prisma.js';
import { findOrCreateUser } from '../../services/userService.js';
import { USER_STATES } from '../../domain/user/userStateMachine.js';
import {
  cancelPendingPaymentOrder,
  createPaymentInvoice,
  checkGatewayPaymentStatus,
  activateSubscription,
  checkUserActiveSubscription,
  hasUsedFreeTrial,
} from '../../services/paymentService.js';
import {
  sendInviteLinkToUser,
  sendPaymentReceiptToServiceChannel,
  sendPaymentReceiptToUser,
} from '../../services/channelService.js';
import { generateKhqrCardBuffer } from '../../services/khqrCardGenerator.js';
import { sendTelegramPhotoBuffer } from '../../utils/telegramPhoto.js';
import { upsertUserState, clearPendingOrder } from '../../services/userStateService.js';
import { getEffectivePricingForUser } from '../../services/promotionService.js';
import {
  getGatewaySettingsSync,
  getPaymentMaintenanceSettingsSync,
} from '../../services/supportSettingsService.js';
import { formatUsdFull, formatUsdShort } from '../../config/pricing.js';
import { logger } from '../../utils/logger.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const formatExpireDate = (dateValue) => {
  if (!dateValue) return 'N/A';
  return new Date(dateValue).toLocaleDateString('km-KH');
};

const formatDiscountPercent = (offer) => {
  if (!offer?.hasDiscount || !offer?.basePrice) return '';
  const pct = Math.round(((offer.basePrice - offer.effectivePrice) / offer.basePrice) * 100);
  return pct > 0 ? ` (-${pct}%)` : '';
};

const formatPlanPriceHtml = (offer) => {
  if (!offer?.hasDiscount) return `${formatUsdFull(offer?.effectivePrice ?? 0)} USD`;
  const pct = formatDiscountPercent(offer);
  return `<s>${formatUsdFull(offer.basePrice)}</s> ➜ <b>${formatUsdFull(offer.effectivePrice)} USD${pct}</b> 🔥`;
};

const formatPromotionLabel = (promo) => {
  if (!promo?.name) return '';
  const safeName = escapeHtml(promo.name);
  const audienceTag = promo.audience === 'FIRST_TIME_ONLY' ? ' (សម្រាប់ការទិញលើកដំបូង)' : '';
  const endTag = promo.endAt ? `\n⏳ <b>ផុតកំណត់:</b> ${formatExpireDate(promo.endAt)}` : '';
  return `${safeName}${audienceTag}${endTag}`;
};

export const buildPaymentPlansMessage = (pricing) => {
  const monthlyPromo = pricing?.monthly?.hasDiscount ? pricing.monthly.promotion : null;
  const lifetimePromo = pricing?.lifetime?.hasDiscount ? pricing.lifetime.promotion : null;
  const hasSameSharedPromo =
    Boolean(monthlyPromo && lifetimePromo) &&
    ((monthlyPromo.id && monthlyPromo.id === lifetimePromo.id) ||
      monthlyPromo.name === lifetimePromo.name);

  const bannerBlock = hasSameSharedPromo
    ? `\n🔥 <b>ប្រូម៉ូសិនកំពុងដំណើរការ:</b> ${formatPromotionLabel(monthlyPromo)}\n`
    : '';

  const monthlyPromoLine =
    !hasSameSharedPromo && monthlyPromo
      ? `🏷️ <b>ប្រូម៉ូសិន:</b> ${formatPromotionLabel(monthlyPromo)}\n`
      : '';

  const lifetimePromoLine =
    !hasSameSharedPromo && lifetimePromo
      ? `🏷️ <b>ប្រូម៉ូសិន:</b> ${formatPromotionLabel(lifetimePromo)}\n`
      : '';

  return (
    `🎉 <b>កញ្ចប់សេវាកម្ម VIP ពិសេសមកដល់ហើយ! 🎁</b>\n` +
    `💎 <b>NIKA VIP Private Channel</b>\n` +
    `${bannerBlock}\n` +
    `<blockquote>` +
    `🛒 <b>កញ្ចប់ទី ១:</b> 🌟 VIP Monthly (${formatUsdShort(pricing.monthly.effectivePrice)} / ខែ)\n` +
    `${monthlyPromoLine}` +
    `🎁 <b>សុពលភាព:</b> ៣០ ថ្ងៃ • ស្វ័យប្រវត្តិ\n` +
    `💲 <b>តម្លៃ:</b> ${formatPlanPriceHtml(pricing.monthly)}\n` +
    `⚡ <b>ការផ្ញើ:</b> ទទួល Invite Link ភ្លាម មិនត្រូវរង់ចាំ\n\n` +
    `🛒 <b>កញ្ចប់ទី ២:</b> 👑 VIP Lifetime (មួយជីវិត)\n` +
    `${lifetimePromoLine}` +
    `🎁 <b>សុពលភាព:</b> គ្មានថ្ងៃផុតកំណត់ • ចំណេញបំផុត\n` +
    `💲 <b>តម្លៃ:</b> ${formatPlanPriceHtml(pricing.lifetime)}\n` +
    `⚡ <b>សុវត្ថិភាព:</b> ចូល Channel ថ្មីបានរហូតទោះ Channel ចាស់ខូច` +
    `</blockquote>\n\n` +
    `✅ <b>ចុចប៊ូតុងខាងក្រោមដើម្បីទិញ៖</b>`
  );
};


/**
 * Handle /payment command & view plans
 * បង្ហាញព័ត៌មានកញ្ចប់សេវាកម្មទាំង ២ ជាមួយរចនាបថ Blockquote និង Emojis
 */
export const paymentCommandHandler = async (ctx, { skipAnswerCb = false } = {}) => {
  if (ctx.callbackQuery && !skipAnswerCb) {
    await ctx.answerCbQuery().catch(() => {});
  }

  let showFreeTrial = true;
  let trialUsed = false;
  let pricing = await getEffectivePricingForUser(null);
  if (ctx.from?.id) {
    try {
      const [subStatus, trialStatus, resolvedPricing] = await Promise.all([
        checkUserActiveSubscription(ctx.from.id),
        hasUsedFreeTrial(ctx.from.id),
        getEffectivePricingForUser(ctx.from.id),
      ]);
      showFreeTrial = !subStatus?.hasAccess;
      trialUsed = Boolean(trialStatus?.used);
      pricing = resolvedPricing;
    } catch {
      showFreeTrial = true;
      trialUsed = false;
    }
  }

  const paymentMessage = buildPaymentPlansMessage(pricing);

  const rows = [
    [
      Markup.button.callback(
        `🌟 VIP 1 ខែ • ${formatUsdShort(pricing.monthly.effectivePrice)}`,
        `pay_plan:MONTHLY:${pricing.monthly.effectivePrice}`
      ),
      Markup.button.callback(
        `👑 មួយជីវិត • ${formatUsdShort(pricing.lifetime.effectivePrice)}`,
        `pay_plan:LIFETIME:${pricing.lifetime.effectivePrice}`
      ),
    ],
  ];
  if (showFreeTrial) {
    rows.push([buildFreeTrialButton(trialUsed)]);
  }
  rows.push([Markup.button.callback('💬 ទំនាក់ទំនង Admin', 'btn_pay_admin')]);

  const keyboard = Markup.inlineKeyboard(rows);

  await ctx.reply(paymentMessage, {
    parse_mode: 'HTML',
    ...keyboard,
  });
};

export const buildSubscriptionNotice = (subStatus, planType) => {
  if (!subStatus?.hasAccess) return '';

  if (subStatus.planType === 'LIFETIME') {
    return (
      `☕ <i>សម្គាល់៖ អ្នកមានកញ្ចប់ VIP Lifetime (មួយជីវិត) រួចហើយ! ` +
      `ប្រសិនបើអ្នកចង់ប៉ាវកាហ្វេ Admin អាចស្កេនទូទាត់បន្ថែមបាន ❤️</i>\n\n`
    );
  }

  if (subStatus.planType === 'MONTHLY' && planType === 'MONTHLY') {
    return (
      `ℹ️ <i>សម្គាល់៖ អ្នកមាន VIP Monthly សកម្មស្រាប់ (ផុតកំណត់៖ ${formatExpireDate(subStatus.expireDate)})។ ` +
      `ការទិញលើកនេះនឹងបូកថែមសុពលភាព +៣០ ថ្ងៃទៀត!</i>\n\n`
    );
  }

  if (subStatus.planType === 'MONTHLY' && planType === 'LIFETIME') {
    return (
      `ℹ️ <i>សម្គាល់៖ អ្នកមាន VIP Monthly សកម្មស្រាប់។ ` +
      `ការទិញលើកនេះនឹងដំឡើងគណនីអ្នកទៅជា VIP Lifetime (មួយជីវិត)!</i>\n\n`
    );
  }

  return '';
};

export const getInvoiceKeyboard = (orderId) => {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🔄 ខ្ញុំបានបង់ប្រាក់រួចរាល់ (Check Payment)', `verify_pay:${orderId}`)],
    [
      Markup.button.callback('🔙 ជ្រើសរើសកញ្ចប់ផ្សេង', 'btn_view_plans'),
      Markup.button.callback('❌ បោះបង់វិក្កយបត្រ', `cancel_pay:${orderId}`),
    ],
  ]);
};

export const buildInvoiceCaption = ({ planTitle, amount, orderId, subStatus, planType }) => {
  const notice = buildSubscriptionNotice(subStatus, planType);

  return (
    `🧾 <b>វិក្កយបត្របង់ប្រាក់ KHQR ស្វ័យប្រវត្តិ 🇰🇭</b>\n\n` +
    notice +
    `<blockquote>` +
    `📦 <b>កញ្ចប់:</b> ${planTitle}\n` +
    `💲 <b>តម្លៃត្រូវបង់:</b> $${amount.toFixed(2)} USD\n` +
    `🔢 <b>Order ID:</b> <code>${orderId}</code>\n` +
    `⚡ <b>ប្រព័ន្ធ:</b> ស្កេនបានគ្រប់ធនាគារ (ABA, Bakong...)` +
    `</blockquote>\n\n` +
    `<blockquote>` +
    `📱 <b>របៀបទូទាត់ប្រាក់:</b>\n` +
    `1️⃣ ថត Screen ឬ Save រូប QR Card នេះ រួចស្កេនតាម App ធនាគារ\n` +
    `2️⃣ បង់ប្រាក់ចំនួន $${amount.toFixed(2)} ឱ្យបានត្រឹមត្រូវ\n` +
    `3️⃣ បង់រួចរាល់ ចុចប៊ូតុង "🔄 ពិនិត្យការទូទាត់" ខាងក្រោម!` +
    `</blockquote>\n\n` +
    `✅ <b>ចុចប៊ូតុងខាងក្រោមក្រោយពេលផ្ទេររួច៖</b>`
  );
};

export const isPaymentMaintenanceEnabled = () =>
  getPaymentMaintenanceSettingsSync().enabled;

export const buildPaymentMaintenanceReply = () => ({
  text:
    `⚠️ ប្រព័ន្ធបង់ប្រាក់ស្វ័យប្រវត្តិ (KHQR) កំពុងមានបញ្ហាបណ្ដោះអាសន្ន\n\n` +
    `បច្ចុប្បន្នប្រព័ន្ធផ្ទៀងផ្ទាត់ធនាគារ (Bakong) កំពុងមានបញ្ហាបច្ចេកទេស និងកំពុងរង់ចាំការ Update ឡើងវិញ។\n\n` +
    `👉 ប្រសិនបើអ្នកចង់ទិញ VIP ឥឡូវនេះ សូមចុចប៊ូតុង 📞 ទាក់ទង Admin ខាងក្រោម ដើម្បីឱ្យ Admin បើកសិទ្ធិ VIP ជូនអ្នកដោយផ្ទាល់!`,
  extra: {
    ...Markup.inlineKeyboard([[Markup.button.callback('📞 ទាក់ទង Admin', 'btn_pay_admin')]]),
  },
});

/**
 * Handle ការជ្រើសរើសកញ្ចប់ និងបង្កើត KHQR Card ស្អាតកម្រិតស្តង់ដារជាតិ
 * ប្រើ In-Flight Lock តាម user ដើម្បីការពារ double-click និងដំណើរការ parallel ដើម្បីបង្កើនល្បឿន
 */
export const createSelectPlanHandler = ({
  getOrCreateUser = findOrCreateUser,
  checkSubscription = checkUserActiveSubscription,
  getPricing = getEffectivePricingForUser,
  showPlans = paymentCommandHandler,
  createInvoice = createPaymentInvoice,
  generateCardBuffer = generateKhqrCardBuffer,
  sendPhoto = sendTelegramPhotoBuffer,
  saveUserState = upsertUserState,
} = {}) => {
  const inFlightUsers = new Set();

  return async (ctx) => {
    if (isPaymentMaintenanceEnabled()) {
      await ctx.answerCbQuery('⚠️ ប្រព័ន្ធបង់ប្រាក់ស្វ័យប្រវត្តិកំពុងផ្អាកបណ្ដោះអាសន្ន').catch(() => {});
      const maintenance = buildPaymentMaintenanceReply();
      await ctx.reply(maintenance.text, maintenance.extra);
      return;
    }

    const userKey = ctx.from?.id ? String(ctx.from.id) : null;

    if (userKey && inFlightUsers.has(userKey)) {
      await ctx.answerCbQuery('⏳ កំពុងបង្កើតវិក្កយបត្រជូនអ្នក សូមរង់ចាំបន្តិច...');
      return;
    }

    if (userKey) {
      inFlightUsers.add(userKey);
    }

    try {
      const t0 = Date.now();
      await ctx.answerCbQuery('🔄 កំពុងបង្កើតវិក្កយបត្រ KHQR Card...');

      if (typeof ctx.sendChatAction === 'function') {
        ctx.sendChatAction('upload_photo').catch(() => {});
      }

      const callbackData = ctx.callbackQuery?.data || '';
      const parts = callbackData.split(':');
      const planType = parts[1] || 'MONTHLY';
      const shownPrice = parts[2] !== undefined && parts[2] !== '' ? Number(parts[2]) : null;
      const planTitle = planType === 'LIFETIME' ? '👑 VIP Lifetime (មួយជីវិត)' : '🌟 VIP Monthly (៣០ ថ្ងៃ)';

      const [{ user }, subStatus, pricing] = await Promise.all([
        getOrCreateUser(ctx.from),
        checkSubscription(ctx.from?.id),
        getPricing(ctx.from?.id),
      ]);
      logger.info({ ms: Date.now() - t0, planType }, 'selectPlan: loaded user & pricing');

      const activeOffer = planType === 'LIFETIME' ? pricing.lifetime : pricing.monthly;
      const amount = activeOffer.effectivePrice;
      const promotionId = activeOffer.promotion?.id || null;

      if (
        shownPrice !== null &&
        Number.isFinite(shownPrice) &&
        Math.abs(shownPrice - amount) > 0.001
      ) {
        await ctx.reply(
          `⚠️ <b>តម្លៃកញ្ចប់ VIP ត្រូវបានផ្លាស់ប្តូរ!</b>\n\n` +
            `Promotion មុននេះបានបញ្ចប់ ឬមានការកែប្រែ។ តម្លៃបច្ចុប្បន្នគឺ <b>${formatUsdFull(amount)} USD</b>។\n` +
            `👉 <i>សូមជ្រើសរើសកញ្ចប់ពីតារាងតម្លៃថ្មីខាងក្រោម៖</i>`,
          { parse_mode: 'HTML' }
        );
        await showPlans(ctx, { skipAnswerCb: true });
        return;
      }

      if (!user) {
        return ctx.reply('❌ មានបញ្ហាក្នុងការទាញយកគណនីរបស់អ្នក។ សូមចុច /start ម្តងទៀត។');
      }

      // ហៅ API Gateway (/api/v1/khqr/generate)
      const invoiceResult = await createInvoice({
        userId: user.id,
        planType,
        amount,
        ...(promotionId ? { promotionId } : {}),
      });
      logger.info({ ms: Date.now() - t0, success: invoiceResult.success, reused: invoiceResult.reused }, 'selectPlan: invoice ready');

      if (!invoiceResult.success) {
        if (invoiceResult.errorCode === 'QR_RATE_LIMITED') {
          return ctx.reply(`⏳ ${invoiceResult.error}`);
        }
        // ⚠️ Gateway ខូច — បង្ហាញសារណែនាំច្បាស់លាស់ ជំនួសការផ្ញើ QR ក្លែងក្លាយ
        if (invoiceResult.errorCode === 'PAYMENT_GATEWAY_UNAVAILABLE') {
          return ctx.reply(
            `⚠️ <b>ប្រព័ន្ធទូទាត់កំពុងជួបបញ្ហាបច្ចេកទេស</b>\n\n` +
            `<blockquote>` +
            `សូមព្យាយាមម្ដងទៀតក្នុងរយៈពេលប៉ុន្មាននាទី\n` +
            `ឬទាក់ទង Admin ដោយផ្ទាល់ ដើម្បីទទួលការណែនាំ` +
            `</blockquote>\n\n` +
            `👉 <i>គ្មានការកាត់ប្រាក់ណាមួយបានកើតឡើងឡើយ។</i>`,
            {
              parse_mode: 'HTML',
              ...Markup.inlineKeyboard([
                [Markup.button.callback('🔄 ព្យាយាមម្ដងទៀត', `pay_plan:${planType}`)],
                [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
              ]),
            }
          );
        }

        return ctx.reply(`❌ បរាជ័យក្នុងការបង្កើត KHQR៖ ${invoiceResult.error}`);
      }

      saveUserState({
        userId: user.id,
        currentState: USER_STATES.AWAITING_PAYMENT,
        lastAction: callbackData || `pay_plan:${planType}`,
        pendingOrderId: invoiceResult.orderId,
      });

      const caption = buildInvoiceCaption({
        planTitle,
        amount,
        orderId: invoiceResult.orderId,
        subStatus,
        planType,
      });

      const keyboard = getInvoiceKeyboard(invoiceResult.orderId);

      try {
        const { merchantName } = getGatewaySettingsSync();
        const cardBuffer = generateCardBuffer({
          qrBase64: invoiceResult.qrImage,
          merchantName,
          amount,
          billNumber: invoiceResult.orderId,
        });
        logger.info({ ms: Date.now() - t0, bytes: cardBuffer?.length }, 'selectPlan: card generated');

        if (!cardBuffer) {
          throw new Error('Missing QR image buffer');
        }

        const botToken = ctx?.telegram?.token;
        const chatId = ctx?.chat?.id ?? ctx?.from?.id;
        if (botToken && botToken !== 'DUMMY_TOKEN' && chatId) {
          await sendPhoto({
            botToken,
            chatId,
            buffer: cardBuffer,
            filename: 'khqr.png',
            caption,
            parseMode: 'HTML',
            replyMarkup: keyboard.reply_markup,
          });
        } else {
          await ctx.replyWithPhoto({ source: cardBuffer, filename: 'khqr.png' }, {
            caption,
            parse_mode: 'HTML',
            ...keyboard,
          });
        }
        logger.info({ ms: Date.now() - t0 }, 'selectPlan: photo sent');
      } catch (err) {
        logger.error({ err }, 'Error replying with QR Card photo:');
        const hasHttpUrl =
          typeof invoiceResult.qrImage === 'string' && /^https?:\/\//i.test(invoiceResult.qrImage);
        const fallbackSuffix = hasHttpUrl
          ? `\n\n<a href="${escapeHtml(invoiceResult.qrImage)}">🔗 ចុចទីនេះដើម្បីបើក QR Code ស្កេន</a>`
          : '\n\n⚠️ <i>មិនអាចបង្ហាញរូបភាព QR Code បានទេ សូមសាកល្បងម្ដងទៀត ឬទាក់ទង Admin។</i>';
        await ctx.reply(caption + fallbackSuffix, {
          parse_mode: 'HTML',
          ...keyboard,
        });
      }
    } finally {
      if (userKey) {
        inFlightUsers.delete(userKey);
      }
    }
  };
};

export const selectPlanHandler = createSelectPlanHandler();

/**
 * Handle ការចុចប៊ូតុងពិនិត្យការទូទាត់ (Verify Payment តាម /api/v1/check/:md5)
 */
export const createVerifyPaymentHandler = ({
  checkStatus = checkGatewayPaymentStatus,
  activate = activateSubscription,
  findUserById = (userId) => prisma.user.findUnique({ where: { id: userId } }),
  sendInvite = sendInviteLinkToUser,
  sendReceipt = sendPaymentReceiptToServiceChannel,
  sendUserReceipt = sendPaymentReceiptToUser,
  clearUserState = clearPendingOrder,
} = {}) => {
  return async (ctx) => {
    const callbackData = ctx.callbackQuery?.data || '';
    const orderId = callbackData.split(':')[1];

    if (!orderId) {
      await ctx.answerCbQuery('❌ មិនស្គាល់លេខវិក្កយបត្រឡើយ');
      return;
    }

    if (isPaymentMaintenanceEnabled()) {
      await ctx.answerCbQuery('⚠️ ប្រព័ន្ធផ្ទៀងផ្ទាត់កំពុងផ្អាកបណ្ដោះអាសន្ន').catch(() => {});
      const maintenance = buildPaymentMaintenanceReply();
      await ctx.reply(maintenance.text, maintenance.extra);
      return;
    }

    await ctx.answerCbQuery('🔄 កំពុងផ្ទៀងផ្ទាត់ជាមួយធនាគារជាតិ NBC...');

    const checkResult = await checkStatus(orderId);

    if (checkResult.paid) {
      const activateResult = await activate(orderId, checkResult.transactionRef);

      if (activateResult.success) {
        const user = await findUserById(activateResult.payment.userId);
        if (user) {
          clearUserState(user.id, USER_STATES.VIP_ACTIVE);

          // ♻️ ការទូទាត់នេះត្រូវបានផ្ទៀងផ្ទាត់រួចហើយ — មិនបន្ថែមថ្ងៃ និងមិនផ្ញើវិក្កយបត្រម្ដងទៀត
          if (activateResult.alreadyProcessed) {
            await sendInvite(user.telegramId, activateResult.payment.planType, orderId);
            await ctx.reply(
              `ℹ️ <b>ការទូទាត់នេះត្រូវបានផ្ទៀងផ្ទាត់រួចហើយ!</b>\n\n` +
              `សមាជិកភាពរបស់អ្នកសកម្មស្រាប់ — គ្មានការបន្ថែមថ្ងៃស្ទួនឡើយ។\n` +
              `ខាងក្រោមជា Invite Link ថ្មីសម្រាប់អ្នក ❤️`,
              { parse_mode: 'HTML' }
            );
            return;
          }

          const inviteResult = await sendInvite(
            user.telegramId,
            activateResult.payment.planType,
            orderId,
            { sendDm: false }
          );

          sendReceipt({ user, payment: activateResult.payment, orderId }).catch(() => {});
          await sendUserReceipt({
            user,
            payment: activateResult.payment,
            subscription: activateResult.subscription,
            orderId,
            inviteLink: inviteResult?.inviteLink,
          }).catch(() => {});
        }
      } else if (checkResult.quotaExhausted) {
      await ctx.reply(
        `⏳ <b>ប្រព័ន្ធពិនិត្យស្វ័យប្រវត្តិកំពុងមមាញឹក (អស់កូតាប្រចាំថ្ងៃ)!</b>\n\n` +
        `<blockquote>` +
        `🔢 <b>លេខវិក្កយបត្រ:</b> <code>${escapeHtml(orderId)}</code>\n` +
        `⚡ <b>ស្ថានភាព:</b> ⏳ រង់ចាំការពិនិត្យដោយ Admin` +
        `</blockquote>\n\n` +
        `👉 ប្រសិនបើអ្នកបានស្កេនបង់ប្រាក់រួចហើយ សូមចុចប៊ូតុង <b>📞 ទាក់ទង Admin</b> ខាងក្រោម រួចផ្ញើរូបភាពវិក្កយបត្រ ដើម្បីឱ្យ Admin បើក VIP ជូនភ្លាមៗ!`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('📞 ទាក់ទង Admin', 'btn_pay_admin')],
            [Markup.button.callback('🔄 សាកល្បងពិនិត្យម្ដងទៀត', `verify_pay:${orderId}`)],
          ]),
        }
      );
    } else if (checkResult.serviceUnavailable) {
      await ctx.reply(
        `⚠️ <b>ការតភ្ជាប់ទៅកាន់ប្រព័ន្ធផ្ទៀងផ្ទាត់កំពុងមានបញ្ហាបណ្ដោះអាសន្ន។</b>\n\n` +
        `<blockquote>` +
        `🔢 <b>លេខវិក្កយបត្រ:</b> <code>${escapeHtml(orderId)}</code>\n` +
        `⚡ <b>ស្ថានភាព:</b> ⏳ កំពុងរង់ចាំការផ្ទៀងផ្ទាត់` +
        `</blockquote>\n\n` +
        `👉 សូមរង់ចាំបន្តិច រួចចុច <b>✅ ពិនិត្យការបង់ប្រាក់</b> ម្ដងទៀត (ប្រសិនបើបានកាត់ទឹកប្រាក់ហើយ សូមរក្សាវិក្កយបត្រទុកដើម្បីផ្ទៀងផ្ទាត់)។`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('🔄 ពិនិត្យការទូទាត់ម្ដងទៀត', `verify_pay:${orderId}`)],
            [Markup.button.callback('📞 ទាក់ទង Admin', 'btn_pay_admin')],
          ]),
        }
      );
    } else {
        await ctx.reply(
          `⚠️ ការទូទាត់ត្រូវបានរកឃើញ ប៉ុន្តែមិនអាចបើកសិទ្ធិ VIP ដោយស្វ័យប្រវត្តិបានទេ (${escapeHtml(activateResult.error || 'សូមទាក់ទង Admin')})។\nលេខវិក្កយបត្រ៖ <code>${escapeHtml(orderId)}</code>`,
          { parse_mode: 'HTML' }
        );
      }
    } else if (checkResult.quotaExhausted) {
      await ctx.reply(
        `⏳ <b>ប្រព័ន្ធពិនិត្យស្វ័យប្រវត្តិកំពុងមមាញឹក (អស់កូតាប្រចាំថ្ងៃ)!</b>\n\n` +
        `<blockquote>` +
        `🔢 <b>លេខវិក្កយបត្រ:</b> <code>${escapeHtml(orderId)}</code>\n` +
        `⚡ <b>ស្ថានភាព:</b> ⏳ រង់ចាំការពិនិត្យដោយ Admin` +
        `</blockquote>\n\n` +
        `👉 ប្រសិនបើអ្នកបានស្កេនបង់ប្រាក់រួចហើយ សូមចុចប៊ូតុង <b>📞 ទាក់ទង Admin</b> ខាងក្រោម រួចផ្ញើរូបភាពវិក្កយបត្រ ដើម្បីឱ្យ Admin បើក VIP ជូនភ្លាមៗ!`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('📞 ទាក់ទង Admin', 'btn_pay_admin')],
            [Markup.button.callback('🔄 សាកល្បងពិនិត្យម្ដងទៀត', `verify_pay:${orderId}`)],
          ]),
        }
      );
    } else if (checkResult.serviceUnavailable) {
      await ctx.reply(
        `⚠️ <b>ការតភ្ជាប់ទៅកាន់ប្រព័ន្ធផ្ទៀងផ្ទាត់កំពុងមានបញ្ហាបណ្ដោះអាសន្ន។</b>\n\n` +
        `<blockquote>` +
        `🔢 <b>លេខវិក្កយបត្រ:</b> <code>${escapeHtml(orderId)}</code>\n` +
        `⚡ <b>ស្ថានភាព:</b> ⏳ កំពុងរង់ចាំការផ្ទៀងផ្ទាត់` +
        `</blockquote>\n\n` +
        `👉 សូមរង់ចាំបន្តិច រួចចុច <b>✅ ពិនិត្យការបង់ប្រាក់</b> ម្ដងទៀត (ប្រសិនបើបានកាត់ទឹកប្រាក់ហើយ សូមរក្សាវិក្កយបត្រទុកដើម្បីផ្ទៀងផ្ទាត់)។`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('🔄 ពិនិត្យការទូទាត់ម្ដងទៀត', `verify_pay:${orderId}`)],
            [Markup.button.callback('📞 ទាក់ទង Admin', 'btn_pay_admin')],
          ]),
        }
      );
    } else {
      await ctx.reply(
        `⏳ <b>ប្រព័ន្ធមិនទាន់ទទួលបានការទូទាត់នៅឡើយទេ!</b>\n\n` +
        `<blockquote>` +
        `🔢 <b>លេខវិក្កយបត្រ:</b> <code>${orderId}</code>\n` +
        `⚡ <b>ស្ថានភាព:</b> ⏳ PENDING (កំពុងរង់ចាំការផ្ទេរប្រាក់)` +
        `</blockquote>\n\n` +
        `👉 សូមប្រាកដថាអ្នកបានផ្ទេរប្រាក់ជោគជ័យតាម App ធនាគាររួចហើយ។\n` +
        `👉 ប្រសិនបើអ្នកទើបតែផ្ទេររួច សូមរង់ចាំ ៥-១០ វិនាទី រួចចុចពិនិត្យម្ដងទៀត។`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('🔄 ពិនិត្យការទូទាត់ម្ដងទៀត', `verify_pay:${orderId}`)],
          ]),
        }
      );
    }
  };
};

export const verifyPaymentButtonHandler = createVerifyPaymentHandler();

export const createCancelPaymentHandler = ({
  getOrCreateUser = findOrCreateUser,
  cancelOrder = cancelPendingPaymentOrder,
} = {}) => {
  return async (ctx) => {
    const callbackData = ctx.callbackQuery?.data || '';
    const orderId = callbackData.split(':')[1] || '';
    const { user } = await getOrCreateUser(ctx.from).catch(() => ({ user: null }));
    const res = await cancelOrder({ userId: user?.id, orderId }).catch(() => ({ cancelled: false }));

    await ctx
      .answerCbQuery(res.cancelled ? '❌ បានបោះបង់វិក្កយបត្ររួចរាល់' : 'ℹ️ វិក្កយបត្រនេះត្រូវបានបិទរួចហើយ')
      .catch(() => {});

    if (typeof ctx.deleteMessage === 'function') {
      await ctx.deleteMessage().catch(() => {});
    }

    await ctx.reply(
      `❌ <b>បានបោះបង់វិក្កយបត្រ <code>${orderId}</code> រួចរាល់។</b>\n\n👉 អ្នកអាចជ្រើសរើសកញ្ចប់ VIP ម្ដងទៀតបានខាងក្រោម៖`,
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('💎 ជ្រើសរើសកញ្ចប់ VIP ម្ដងទៀត', 'btn_view_plans')],
        ]),
      }
    );
  };
};

export const cancelPaymentButtonHandler = createCancelPaymentHandler();

export const paymentAdminHandler = async (ctx) => {
  await contactAdminHandler(ctx);
};
