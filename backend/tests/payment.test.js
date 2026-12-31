import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  paymentCommandHandler,
  buildPaymentPlansMessage,
  createSelectPlanHandler,
  createVerifyPaymentHandler,
  getInvoiceKeyboard,
  buildInvoiceCaption,
} from '../src/handlers/commands/payment.js';

const createMockContext = (callbackData = 'pay_plan:MONTHLY') => {
  const calls = {
    answerCbQuery: [],
    sendChatAction: [],
    reply: [],
    replyWithPhoto: [],
  };

  const ctx = {
    from: { id: 999111, first_name: 'Nika' },
    callbackQuery: { id: 'cb-pay', data: callbackData },
    answerCbQuery: async (text) => {
      calls.answerCbQuery.push(text);
    },
    sendChatAction: async (action) => {
      calls.sendChatAction.push(action);
    },
    reply: async (text, extra) => {
      calls.reply.push({ text, extra });
    },
    replyWithPhoto: async (photo, extra) => {
      calls.replyWithPhoto.push({ photo, extra });
    },
  };

  return { ctx, calls };
};

describe('Payment / KHQR Invoice & Repeat Purchase feature', () => {
  it('does not include Website: https://lorndavid.online/ in paymentCommandHandler message and answers callbackQuery', async () => {
    const { ctx, calls } = createMockContext('btn_view_plans');
    await paymentCommandHandler(ctx);

    assert.equal(calls.answerCbQuery.length, 1);
    assert.equal(calls.reply.length, 1);
    assert.doesNotMatch(calls.reply[0].text, /lorndavid\.online/);
  });

  it('removes Bakong Deeplink button from invoice keyboard', () => {
    const keyboard = getInvoiceKeyboard('INV-123');
    const rows = keyboard.reply_markup.inline_keyboard;

    assert.equal(rows.length, 2);
    assert.equal(rows[0][0].callback_data, 'verify_pay:INV-123');
    assert.equal(rows[1][0].callback_data, 'btn_view_plans');

    const flatTexts = rows.flat().map((b) => b.text);
    assert.equal(
      flatTexts.some((t) => t.includes('Bakong Deeplink')),
      false
    );
  });

  it('updates step 1 instruction to not reference removed Bakong Deeplink button', () => {
    const caption = buildInvoiceCaption({
      planTitle: '🌟 VIP Monthly (៣០ ថ្ងៃ)',
      amount: 1,
      orderId: 'INV-123',
      subStatus: { hasAccess: false },
      planType: 'MONTHLY',
    });

    assert.doesNotMatch(caption, /ចុចប៊ូតុង "📲 បើក App ធនាគារ"/);
    assert.match(caption, /ថត Screen ឬ Save រូប QR Card នេះ/);
  });

  it('shows +30 days extension notice when active MONTHLY user buys $1/month again', async () => {
    const handler = createSelectPlanHandler({
      getOrCreateUser: async () => ({ user: { id: 'user-1' } }),
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'MONTHLY',
        expireDate: '2026-12-20T00:00:00.000Z',
      }),
      createInvoice: async () => ({
        success: true,
        orderId: 'INV-EXTEND-1',
        qrImage: 'data:image/png;base64,abc',
        deeplink: 'https://bakong.example/deeplink',
      }),
      generateCardBuffer: () => Buffer.from('fake-png'),
      saveUserState: async () => null,
    });

    const { ctx, calls } = createMockContext('pay_plan:MONTHLY');
    await handler(ctx);

    assert.equal(calls.replyWithPhoto.length, 1);
    const { extra } = calls.replyWithPhoto[0];
    assert.match(extra.caption, /អ្នកមាន VIP Monthly សកម្មស្រាប់/);
    assert.match(extra.caption, /\+៣០ ថ្ងៃទៀត/);
    assert.equal(extra.reply_markup.inline_keyboard.length, 2);
    assert.equal(extra.reply_markup.inline_keyboard[0][0].callback_data, 'verify_pay:INV-EXTEND-1');
  });

  it('allows LIFETIME user to buy again as coffee support with friendly notice', async () => {
    const handler = createSelectPlanHandler({
      getOrCreateUser: async () => ({ user: { id: 'user-2' } }),
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'LIFETIME',
        expireDate: null,
      }),
      createInvoice: async () => ({
        success: true,
        orderId: 'INV-COFFEE-1',
        qrImage: 'data:image/png;base64,abc',
      }),
      generateCardBuffer: () => Buffer.from('fake-png'),
      saveUserState: async () => null,
    });

    const { ctx, calls } = createMockContext('pay_plan:MONTHLY');
    await handler(ctx);

    assert.equal(calls.replyWithPhoto.length, 1);
    const { caption } = calls.replyWithPhoto[0].extra;
    assert.match(caption, /VIP Lifetime/);
    assert.match(caption, /ប៉ាវកាហ្វេ Admin/);
  });

  it('prevents duplicate invoice creation on rapid double-click and releases lock afterward', async () => {
    let invoiceCallCount = 0;
    let releaseInvoice;
    const invoiceGate = new Promise((resolve) => {
      releaseInvoice = resolve;
    });

    const handler = createSelectPlanHandler({
      getOrCreateUser: async () => ({ user: { id: 'user-lock' } }),
      checkSubscription: async () => ({ hasAccess: false }),
      createInvoice: async () => {
        invoiceCallCount += 1;
        await invoiceGate;
        return {
          success: true,
          orderId: `INV-LOCK-${invoiceCallCount}`,
          qrImage: 'data:image/png;base64,abc',
        };
      },
      generateCardBuffer: () => Buffer.from('fake-png'),
      saveUserState: async () => null,
    });

    const first = createMockContext('pay_plan:MONTHLY');
    const second = createMockContext('pay_plan:MONTHLY');

    const p1 = handler(first.ctx);
    // Allow p1 to enter createInvoice before second click arrives
    await new Promise((r) => setTimeout(r, 10));
    const p2 = handler(second.ctx);

    releaseInvoice();
    await Promise.all([p1, p2]);

    assert.equal(invoiceCallCount, 1);
    assert.deepEqual(first.calls.sendChatAction, ['upload_photo']);
    assert.match(second.calls.answerCbQuery[0], /សូមរង់ចាំបន្តិច/);

    // After lock is released, a subsequent click should succeed
    const third = createMockContext('pay_plan:MONTHLY');
    await handler(third.ctx);
    assert.equal(invoiceCallCount, 2);
  });

  it('sends single unified user receipt with invite link and service receipt after verifying payment', async () => {
    let receiptArgs = null;
    let userReceiptArgs = null;
    let inviteArgs = null;
    const handler = createVerifyPaymentHandler({
      checkStatus: async () => ({ paid: true, transactionRef: 'TXN-1' }),
      activate: async () => ({
        success: true,
        payment: { userId: 'user-1', planType: 'MONTHLY' },
        subscription: { planType: 'MONTHLY', expireDate: '2027-01-19T00:00:00.000Z' },
      }),
      findUserById: async () => ({ id: 'user-1', telegramId: '999111', name: 'Nika' }),
      sendInvite: async (telegramId, planType, orderId, opts) => {
        inviteArgs = { telegramId, planType, orderId, opts };
        return { success: true, inviteLink: 'https://t.me/+unified-invite' };
      },
      sendReceipt: async (args) => {
        receiptArgs = args;
      },
      sendUserReceipt: async (args) => {
        userReceiptArgs = args;
      },
      clearUserState: async () => null,
    });

    const { ctx, calls } = createMockContext('verify_pay:INV-EXTEND-1');
    await handler(ctx);

    assert.equal(calls.reply.length, 0);
    assert.deepEqual(inviteArgs, {
      telegramId: '999111',
      planType: 'MONTHLY',
      orderId: 'INV-EXTEND-1',
      opts: { sendDm: false },
    });
    assert.equal(userReceiptArgs.orderId, 'INV-EXTEND-1');
    assert.equal(userReceiptArgs.inviteLink, 'https://t.me/+unified-invite');
    assert.equal(userReceiptArgs.subscription.expireDate, '2027-01-19T00:00:00.000Z');
    assert.equal(receiptArgs.orderId, 'INV-EXTEND-1');
    assert.equal(receiptArgs.user.name, 'Nika');
  });

  it('alerts user and refreshes plans when shown promotion price changed before clicking buy', async () => {
    let invoiceCalled = false;
    let refreshedPlans = false;
    const handler = createSelectPlanHandler({
      getOrCreateUser: async () => ({ user: { id: 1, telegramId: '999111', name: 'Nika' } }),
      checkSubscription: async () => ({ hasAccess: false }),
      getPricing: async () => ({
        isFirstTimeBuyer: true,
        monthly: { basePrice: 4, effectivePrice: 4, hasDiscount: false, promotion: null },
        lifetime: { basePrice: 15, effectivePrice: 15, hasDiscount: false, promotion: null },
      }),
      showPlans: async () => {
        refreshedPlans = true;
      },
      createInvoice: async () => {
        invoiceCalled = true;
        return { success: true };
      },
    });

    const { ctx, calls } = createMockContext('pay_plan:MONTHLY:1');
    await handler(ctx);

    assert.equal(invoiceCalled, false);
    assert.equal(refreshedPlans, true);
    assert.equal(calls.reply.length, 1);
    assert.match(calls.reply[0].text, /តម្លៃកញ្ចប់ VIP ត្រូវបានផ្លាស់ប្តូរ/);
    assert.match(calls.reply[0].text, /\$4\.00 USD/);
  });

  it('buildPaymentPlansMessage shows single shared promotion banner and discount percentages', () => {
    const sharedPromo = {
      id: 'promo-1',
      name: 'Grand Opening Sale',
      audience: 'FIRST_TIME_ONLY',
      endAt: '2026-12-31T00:00:00.000Z',
    };
    const msg = buildPaymentPlansMessage({
      monthly: { basePrice: 4, effectivePrice: 2, hasDiscount: true, promotion: sharedPromo },
      lifetime: { basePrice: 15, effectivePrice: 7, hasDiscount: true, promotion: sharedPromo },
    });

    assert.match(msg, /🔥 <b>ប្រូម៉ូសិនកំពុងដំណើរការ:<\/b> Grand Opening Sale \(សម្រាប់ការទិញលើកដំបូង\)\n⏳ <b>ផុតកំណត់:<\/b>/);
    assert.match(msg, /\(-50%\)/);
    assert.match(msg, /\(-53%\)/);
    assert.doesNotMatch(msg, /🏷️ <b>ប្រូម៉ូសិន:<\/b>/);
  });

  it('buildPaymentPlansMessage shows per-plan promotion lines when monthly and lifetime have different promotions', () => {
    const msg = buildPaymentPlansMessage({
      monthly: {
        basePrice: 4,
        effectivePrice: 2,
        hasDiscount: true,
        promotion: { id: 'p-m', name: '<New & Hot>', audience: 'FIRST_TIME_ONLY', endAt: null },
      },
      lifetime: {
        basePrice: 15,
        effectivePrice: 7,
        hasDiscount: true,
        promotion: { id: 'p-l', name: 'Weekend Flash', audience: 'ALL', endAt: '2026-12-20T00:00:00.000Z' },
      },
    });

    assert.doesNotMatch(msg, /🔥 <b>ប្រូម៉ូសិនកំពុងដំណើរការ:<\/b>/);
    assert.match(msg, /🏷️ <b>ប្រូម៉ូសិន:<\/b> &lt;New &amp; Hot&gt; \(សម្រាប់ការទិញលើកដំបូង\)/);
    assert.match(msg, /🏷️ <b>ប្រូម៉ូសិន:<\/b> Weekend Flash\n⏳ <b>ផុតកំណត់:<\/b>/);
  });

  it('buildPaymentPlansMessage omits promotion labels when no promotion is active', () => {
    const msg = buildPaymentPlansMessage({
      monthly: { basePrice: 4, effectivePrice: 4, hasDiscount: false, promotion: null },
      lifetime: { basePrice: 15, effectivePrice: 15, hasDiscount: false, promotion: null },
    });

    assert.doesNotMatch(msg, /ប្រូម៉ូសិន/);
    assert.match(msg, /\$4\.00 USD/);
    assert.match(msg, /\$15\.00 USD/);
  });

  it('pauses plan selection and verify when PAYMENT_MAINTENANCE_ENABLED=true and shows Contact Admin button', async () => {
    const prev = process.env.PAYMENT_MAINTENANCE_ENABLED;
    process.env.PAYMENT_MAINTENANCE_ENABLED = 'true';

    try {
      let invoiceCalled = false;
      const selectReplies = [];
      const selectHandler = createSelectPlanHandler({
        createInvoice: async () => {
          invoiceCalled = true;
          return { success: true };
        },
      });

      await selectHandler({
        from: { id: 101 },
        callbackQuery: { data: 'pay_plan:MONTHLY:1' },
        answerCbQuery: async () => {},
        reply: async (text, extra) => selectReplies.push({ text, extra }),
      });

      assert.equal(invoiceCalled, false);
      assert.equal(selectReplies.length, 1);
      assert.match(selectReplies[0].text, /កំពុងមានបញ្ហាបណ្ដោះអាសន្ន/);
      assert.equal(selectReplies[0].extra.reply_markup.inline_keyboard[0][0].callback_data, 'btn_pay_admin');

      let checkCalled = false;
      const verifyReplies = [];
      const verifyHandler = createVerifyPaymentHandler({
        checkStatus: async () => {
          checkCalled = true;
          return { paid: false };
        },
      });

      await verifyHandler({
        callbackQuery: { data: 'verify_pay:INV-MAINT-1' },
        answerCbQuery: async () => {},
        reply: async (text, extra) => verifyReplies.push({ text, extra }),
      });

      assert.equal(checkCalled, false);
      assert.equal(verifyReplies.length, 1);
      assert.match(verifyReplies[0].text, /ទាក់ទង Admin/);
      assert.equal(verifyReplies[0].extra.reply_markup.inline_keyboard[0][0].callback_data, 'btn_pay_admin');
    } finally {
      if (prev === undefined) delete process.env.PAYMENT_MAINTENANCE_ENABLED;
      else process.env.PAYMENT_MAINTENANCE_ENABLED = prev;
    }
  });
});
