import { Markup } from 'telegraf';
import { prisma } from '../../database/prisma.js';
import { findOrCreateUser } from '../../services/userService.js';
import {
  createPaymentInvoice,
  checkGatewayPaymentStatus,
  activateSubscription,
} from '../../services/paymentService.js';
import { sendInviteLinkToUser } from '../../services/channelService.js';

/**
 * Handle /payment command & view plans
 * បង្ហាញព័ត៌មានកញ្ចប់សេវាកម្មទាំង ២ ជាមួយរចនាបថ Blockquote និង Emojis ដូចក្នុងរូបភាព
 */
export const paymentCommandHandler = async (ctx) => {
  const paymentMessage =
    `🎉 <b>កញ្ចប់សេវាកម្ម VIP ពិសេសមកដល់ហើយ! 🎁</b>\n` +
    `💎 <b>NIKA VIP Private Channel</b>\n\n` +
    `<blockquote>` +
    `🛒 <b>កញ្ចប់ទី ១:</b> 🌟 VIP Monthly ($1 / ខែ)\n` +
    `🎁 <b>សុពលភាព:</b> ៣០ ថ្ងៃ • ស្វ័យប្រវត្តិ\n` +
    `💲 <b>តម្លៃ:</b> $1.00 USD\n` +
    `⚡ <b>ការផ្ញើ:</b> ទទួល Invite Link ភ្លាម មិនត្រូវរង់ចាំ\n\n` +
    `🛒 <b>កញ្ចប់ទី ២:</b> 👑 VIP Lifetime (មួយជីវិត)\n` +
    `🎁 <b>សុពលភាព:</b> គ្មានថ្ងៃផុតកំណត់ • ចំណេញបំផុត\n` +
    `💲 <b>តម្លៃ:</b> $5.00 USD\n` +
    `⚡ <b>សុវត្ថិភាព:</b> ចូល Channel ថ្មីបានរហូតទោះ Channel ចាស់ខូច` +
    `</blockquote>\n\n` +
    `🌐 <b>Website:</b> https://lorndavid.online/\n` +
    `✅ <b>ចុចប៊ូតុងខាងក្រោមដើម្បីទិញ៖</b>`;

  const keyboard = Markup.inlineKeyboard([
    [
      Markup.button.callback('🛒 ជាវកញ្ចប់ $1 / ខែ', 'pay_plan:MONTHLY'),
      Markup.button.callback('👑 ជាវមួយជីវិត $5', 'pay_plan:LIFETIME'),
    ],
    [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
  ]);

  await ctx.reply(paymentMessage, {
    parse_mode: 'HTML',
    ...keyboard,
  });
};

/**
 * Handle ការជ្រើសរើសកញ្ចប់ និងបង្កើត KHQR ដោយស្វ័យប្រវត្តិ
 */
export const selectPlanHandler = async (ctx) => {
  await ctx.answerCbQuery('🔄 កំពុងបង្កើតវិក្កយបត្រ KHQR...');

  const callbackData = ctx.callbackQuery?.data || '';
  const planType = callbackData.split(':')[1] || 'MONTHLY';
  const amount = planType === 'LIFETIME' ? 5.00 : 1.00;
  const planTitle = planType === 'LIFETIME' ? '👑 VIP Lifetime (មួយជីវិត)' : '🌟 VIP Monthly (៣០ ថ្ងៃ)';

  const { user } = await findOrCreateUser(ctx.from);
  if (!user) {
    return ctx.reply('❌ មានបញ្ហាក្នុងការទាញយកគណនីរបស់អ្នក។ សូមចុច /start ម្តងទៀត។');
  }

  const invoiceResult = await createPaymentInvoice({
    userId: user.id,
    planType,
    amount,
  });

  if (!invoiceResult.success) {
    return ctx.reply(`❌ បរាជ័យក្នុងការបង្កើត KHQR៖ ${invoiceResult.error}`);
  }

  const caption =
    `🧾 <b>វិក្កយបត្របង់ប្រាក់ KHQR ស្វ័យប្រវត្តិ 🇰🇭</b>\n\n` +
    `<blockquote>` +
    `📦 <b>កញ្ចប់:</b> ${planTitle}\n` +
    `💲 <b>តម្លៃត្រូវបង់:</b> $${amount.toFixed(2)} USD\n` +
    `🔢 <b>Order ID:</b> <code>${invoiceResult.orderId}</code>\n` +
    `⚡ <b>ប្រព័ន្ធ:</b> ស្កេនបានគ្រប់ធនាគារ (ABA, Bakong...)` +
    `</blockquote>\n\n` +
    `<blockquote>` +
    `📱 <b>របៀបទូទាត់ប្រាក់:</b>\n` +
    `1️⃣ ថតអេក្រង់ (Screenshot) ឬ Save រូបភាព QR នេះ\n` +
    `2️⃣ បើក App ធនាគាររបស់អ្នក រួចស្កេនបង់ប្រាក់ $${amount.toFixed(2)}\n` +
    `3️⃣ បង់រួចរាល់ ចុចប៊ូតុង "🔄 ពិនិត្យការទូទាត់" ខាងក្រោម!` +
    `</blockquote>\n\n` +
    `✅ <b>ចុចប៊ូតុងខាងក្រោមក្រោយពេលផ្ទេររួច៖</b>`;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🔄 ខ្ញុំបានបង់ប្រាក់រួចរាល់ (Check Payment)', `verify_pay:${invoiceResult.orderId}`)],
    [Markup.button.callback('🔙 ជ្រើសរើសកញ្ចប់ផ្សេង', 'btn_view_plans')],
  ]);

  try {
    await ctx.replyWithPhoto(invoiceResult.qrImage, {
      caption,
      parse_mode: 'HTML',
      ...keyboard,
    });
  } catch (err) {
    await ctx.reply(
      caption + `\n\n<a href="${invoiceResult.qrImage}">🔗 ចុចទីនេះដើម្បីបើក QR Code ស្កេន</a>`,
      {
        parse_mode: 'HTML',
        ...keyboard,
      }
    );
  }
};

/**
 * Handle ការចុចប៊ូតុងពិនិត្យការទូទាត់ (Verify Payment)
 */
export const verifyPaymentButtonHandler = async (ctx) => {
  const callbackData = ctx.callbackQuery?.data || '';
  const orderId = callbackData.split(':')[1];

  if (!orderId) {
    await ctx.answerCbQuery('❌ មិនស្គាល់លេខវិក្កយបត្រឡើយ');
    return;
  }

  await ctx.answerCbQuery('🔄 កំពុងផ្ទៀងផ្ទាត់ជាមួយធនាគារ...');

  const checkResult = await checkGatewayPaymentStatus(orderId);

  if (checkResult.paid) {
    const activateResult = await activateSubscription(orderId, checkResult.transactionRef);

    if (activateResult.success) {
      const user = await prisma.user.findUnique({ where: { id: activateResult.payment.userId } });
      if (user) {
        await sendInviteLinkToUser(user.telegramId, activateResult.payment.planType, orderId);
        await ctx.reply('✅ ការទូទាត់របស់អ្នកត្រូវបានផ្ទៀងផ្ទាត់ជោគជ័យ! សូមពិនិត្យមើលសារ invite link ខាងលើ។');
      }
    }
  } else {
    await ctx.reply(
      `⏳ <b>ប្រព័ន្ធមិនទាន់ទទួលបានការទូទាត់នៅឡើយទេ!</b>\n\n` +
      `<blockquote>` +
      `🔢 <b>លេខវិក្កយបត្រ:</b> <code>${orderId}</code>\n` +
      `⚡ <b>ស្ថានភាព:</b> ⏳ PENDING (កំពុងរង់ចាំលុយចូល)` +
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

export const paymentAdminHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply('📞 សម្រាប់ជំនួយបន្ថែម សូមទាក់ទងមកកាន់ Admin តាម Telegram: @AdminSupport');
};
