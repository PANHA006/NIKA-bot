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
 * បង្ហាញព័ត៌មានកញ្ចប់សេវាកម្មទាំង ២ ($1/ខែ និង $5/មួយជីវិត)
 */
export const paymentCommandHandler = async (ctx) => {
  const paymentMessage =
    `💳 **ជ្រើសរើសកញ្ចប់សេវាកម្ម VIP (Pricing Plans):**\n\n` +
    `🌟 **១. កញ្ចប់ VIP Monthly ($1 / ខែ):**\n` +
    `• តម្លៃ៖ **$1.00** ក្នុងមួយខែ\n` +
    `• សុពលភាព៖ **៣០ ថ្ងៃ** គិតចាប់ពីថ្ងៃបង់ប្រាក់\n` +
    `• ស័ក្តិសមសម្រាប់អ្នកចង់សាកល្បង ឬបង់ម្ដងមួយខែ\n\n` +
    `👑 **២. កញ្ចប់ VIP Lifetime ($5 មួយជីវិត):**\n` +
    `• តម្លៃ៖ **$5.00** តែម្ដងគត់\n` +
    `• សុពលភាព៖ **គ្មានថ្ងៃផុតកំណត់** (ប្រើប្រាស់រហូត)\n` +
    `• ចំណេញបំផុត មិនបាច់បង់ប្រចាំខែទៀតឡើយ\n\n` +
    `🇰🇭 **ការទូទាត់ប្រាក់ស្វ័យប្រវត្តិ (Bakong KHQR):**\n` +
    `• ស្កេនបានគ្រប់ធនាគារ (ABA, Wing, ACLEDA, Sathapana, etc.)\n` +
    `• ផ្ទៀងផ្ទាត់ស្វ័យប្រវត្តិ ១០០% តាមរយៈ API lorndavid.online\n` +
    `• ទទួលបាន Invite Link ចូល Channel ភ្លាមៗក្នុង ២-៣ វិនាទី!`;

  const keyboard = Markup.inlineKeyboard([
    [
      Markup.button.callback('🌟 ជាវកញ្ចប់ $1 / ខែ', 'pay_plan:MONTHLY'),
      Markup.button.callback('👑 ជាវកញ្ចប់ $5 / មួយជីវិត', 'pay_plan:LIFETIME'),
    ],
    [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
  ]);

  await ctx.replyWithMarkdown(paymentMessage, keyboard);
};

/**
 * Handle ការជ្រើសរើសកញ្ចប់ និងបង្កើត KHQR ដោយស្វ័យប្រវត្តិ
 */
export const selectPlanHandler = async (ctx) => {
  await ctx.answerCbQuery('🔄 កំពុងបង្កើតវិក្កយបត្រ KHQR...');

  const callbackData = ctx.callbackQuery?.data || '';
  const planType = callbackData.split(':')[1] || 'MONTHLY'; // "MONTHLY" ឬ "LIFETIME"
  const amount = planType === 'LIFETIME' ? 5.00 : 1.00;
  const planTitle = planType === 'LIFETIME' ? '👑 VIP Lifetime ($5 មួយជីវិត)' : '🌟 VIP Monthly ($1 / ៣០ ថ្ងៃ)';

  // ស្វែងរក ឬបង្កើត User
  const { user } = await findOrCreateUser(ctx.from);
  if (!user) {
    return ctx.reply('❌ មានបញ្ហាក្នុងការទាញយកគណនីរបស់អ្នក។ សូមចុច /start ម្តងទៀត។');
  }

  // បង្កើត Invoice និងទាញយក KHQR
  const invoiceResult = await createPaymentInvoice({
    userId: user.id,
    planType,
    amount,
  });

  if (!invoiceResult.success) {
    return ctx.reply(`❌ បរាជ័យក្នុងការបង្កើត KHQR៖ ${invoiceResult.error}`);
  }

  const caption =
    `🧾 **វិក្កយបត្របង់ប្រាក់ KHQR ស្វ័យប្រវត្តិ**\n\n` +
    `📦 **កញ្ចប់សេវាកម្ម៖** ${planTitle}\n` +
    `💰 **ចំនួនទឹកប្រាក់៖** **$${amount.toFixed(2)} USD**\n` +
    `🔢 **លេខវិក្កយបត្រ (Order ID):** \`${invoiceResult.orderId}\`\n\n` +
    `📱 **របៀបទូទាត់ប្រាក់៖**\n` +
    `1️⃣ ថតអេក្រង់ (Screenshot) ឬ Save រូបភាព QR នេះ\n` +
    `2️⃣ បើក App ធនាគារណាមួយរបស់អ្នក (ABA, Bakong, Wing, ACLEDA...)\n` +
    `3️⃣ ស្កេនទូទាត់ប្រាក់ឱ្យបានត្រឹមចំនួន $${amount.toFixed(2)}\n` +
    `4️⃣ ក្រោយពេលបង់ប្រាក់រួច សូមចុចប៊ូតុង **"🔄 ពិនិត្យការទូទាត់"** ខាងក្រោម!`;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🔄 ខ្ញុំបានបង់ប្រាក់រួចរាល់ (Check Payment)', `verify_pay:${invoiceResult.orderId}`)],
    [Markup.button.callback('🔙 ជ្រើសរើសកញ្ចប់ផ្សេង', 'btn_view_plans')],
  ]);

  try {
    await ctx.replyWithPhoto(invoiceResult.qrImage, {
      caption,
      parse_mode: 'Markdown',
      ...keyboard,
    });
  } catch (err) {
    // Fallback បើមិនអាចផ្ញើរូបភាពបាន
    await ctx.replyWithMarkdown(
      caption + `\n\n[🔗 ចុចទីនេះដើម្បីបើក QR Code](${invoiceResult.qrImage})`,
      keyboard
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

  // ប្រសិនបើការទូទាត់ជោគជ័យ
  if (checkResult.paid) {
    // Activate សមាជិកភាព
    const activateResult = await activateSubscription(orderId, checkResult.transactionRef);

    if (activateResult.success) {
      const user = await prisma.user.findUnique({ where: { id: activateResult.payment.userId } });
      if (user) {
        // ផ្ញើ Invite Link ចូល Channel
        await sendInviteLinkToUser(user.telegramId, activateResult.payment.planType, orderId);
        await ctx.reply('✅ ការទូទាត់របស់អ្នកត្រូវបានផ្ទៀងផ្ទាត់ជោគជ័យ! សូមពិនិត្យមើលសារ invite link ខាងលើ។');
      }
    }
  } else {
    // មិនទាន់ឃើញលុយចូល
    await ctx.reply(
      `⏳ **ប្រព័ន្ធមិនទាន់ទទួលបានការទូទាត់នៅឡើយទេ!**\n\n` +
      `• លេខវិក្កយបត្រ៖ \`${orderId}\`\n` +
      `• ស្ថានភាព៖ **PENDING** (កំពុងរង់ចាំ)\n\n` +
      `👉 សូមប្រាកដថាអ្នកបានផ្ទេរប្រាក់ជោគជ័យតាម App ធនាគាររួចហើយ។\n` +
      `👉 ប្រសិនបើអ្នកទើបតែផ្ទេររួច សូមរង់ចាំប្រហែល ៥ ទៅ ១០ វិនាទី រួចចុចប៊ូតុង **"🔄 ពិនិត្យការទូទាត់"** ម្ដងទៀត។`,
      Markup.inlineKeyboard([
        [Markup.button.callback('🔄 ពិនិត្យការទូទាត់ម្ដងទៀត', `verify_pay:${orderId}`)],
      ])
    );
  }
};

export const paymentAdminHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply('📞 សម្រាប់ជំនួយបន្ថែម សូមទាក់ទងមកកាន់ Admin តាម Telegram: @AdminSupport');
};
