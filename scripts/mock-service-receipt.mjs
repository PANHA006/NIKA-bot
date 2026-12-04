/**
 * Mock Script — សាកល្បងផ្ញើវិក្កយបត្រ (Receipt) ទៅ Service Channel / Group
 *
 * របៀបរត់៖
 *   1) Mock mode (លំនាំដើម — បង្ហាញតែក្នុង console, មិនផ្ញើទៅ Telegram ពិត)៖
 *      node scripts/mock-service-receipt.mjs
 *
 *   2) Live mode (ផ្ញើសារសាកល្បងទៅ Channel SERVICE_CHANNEL_ID ពិតក្នុង Telegram)៖
 *      PowerShell: $env:LIVE="true"; node scripts/mock-service-receipt.mjs
 *      Bash:       LIVE=true node scripts/mock-service-receipt.mjs
 */
import { bot } from '../backend/src/config/bot.js';
import {
  buildServiceReceiptMessage,
  sendPaymentReceiptToServiceChannel,
} from '../backend/src/services/channelService.js';

const isLive = String(process.env.LIVE || '').toLowerCase() === 'true';
const planType = String(process.env.PLAN || 'MONTHLY').toUpperCase() === 'LIFETIME'
  ? 'LIFETIME'
  : 'MONTHLY';
const amount = planType === 'LIFETIME' ? 5.0 : 1.0;
const orderId = `MOCK-${Date.now()}`;
const targetChannelId = process.env.SERVICE_CHANNEL_ID || '-1005971383525';

const mockUser = {
  id: 1,
  name: 'Sokha Test',
  username: 'sokha_vip',
  telegramId: '721998867',
};

const mockPayment = {
  orderId,
  planType,
  amount,
  paidAt: new Date(),
  transactionRef: `TXN-MOCK-${Math.floor(Math.random() * 100000)}`,
};

const sentMessages = [];
const mockTelegram = {
  sendMessage: async (chatId, text, options) => {
    sentMessages.push({ chatId, text, options });
    return { message_id: 9001, chat: { id: chatId } };
  },
};

const run = async () => {
  const previewText = buildServiceReceiptMessage({
    user: mockUser,
    payment: mockPayment,
    orderId,
  });

  const telegramClient = isLive ? bot.telegram : mockTelegram;
  const result = await sendPaymentReceiptToServiceChannel(
    { user: mockUser, payment: mockPayment, orderId },
    telegramClient,
    targetChannelId
  );

  console.log('=== Service Receipt Result ===');
  console.log(
    JSON.stringify(
      {
        mode: isLive ? 'LIVE_TELEGRAM' : 'MOCK',
        result,
        targetChannelId,
        ...(isLive ? {} : { sentCount: sentMessages.length }),
      },
      null,
      2
    )
  );
  console.log('\n=== Receipt Message Payload (HTML) ===');
  console.log(previewText);
};

run().catch((err) => {
  console.error('Mock receipt failed:', err);
  process.exit(1);
});
