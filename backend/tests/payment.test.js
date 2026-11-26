import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  paymentCommandHandler,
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

  it('shows new expiration date and sends receipt to NIKA sevice after verifying payment', async () => {
    let receiptArgs = null;
    const handler = createVerifyPaymentHandler({
      checkStatus: async () => ({ paid: true, transactionRef: 'TXN-1' }),
      activate: async () => ({
        success: true,
        payment: { userId: 'user-1', planType: 'MONTHLY' },
        subscription: { planType: 'MONTHLY', expireDate: '2027-01-19T00:00:00.000Z' },
      }),
      findUserById: async () => ({ id: 'user-1', telegramId: '999111', name: 'Nika' }),
      sendInvite: async () => {},
      sendReceipt: async (args) => {
        receiptArgs = args;
      },
      clearUserState: async () => null,
    });

    const { ctx, calls } = createMockContext('verify_pay:INV-EXTEND-1');
    await handler(ctx);

    assert.equal(calls.reply.length, 1);
    assert.match(calls.reply[0].text, /កាលបរិច្ឆេទផុតកំណត់ថ្មី/);
    assert.equal(receiptArgs.orderId, 'INV-EXTEND-1');
    assert.equal(receiptArgs.user.name, 'Nika');
  });
});
