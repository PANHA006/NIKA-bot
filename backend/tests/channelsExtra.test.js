import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  maskText,
  buildServiceReceiptMessage,
  sendPaymentReceiptToServiceChannel,
  postVideoToFreeChannel,
  getPublicChannelLink,
  SERVICE_CHANNEL_ID,
  FREE_CHANNEL_ID,
} from '../src/services/channelService.js';

describe('Extra Channels (NIKA sevice & NIKA free)', () => {
  it('masks name, username, and telegramId for privacy', () => {
    assert.equal(maskText('Nika', 2, 0), 'Ni***');
    assert.equal(maskText('users_your_baby', 2, 0), 'us***');
    assert.equal(maskText('7218162967', 3, 2), '721***67');
    assert.equal(maskText('A', 2, 0), 'A***');
  });

  it('builds masked receipt message with orderId, plan, and amount', () => {
    const msg = buildServiceReceiptMessage({
      user: { name: 'Nika', username: 'users_your_baby', telegramId: '7218162967' },
      payment: { planType: 'MONTHLY', amount: 1, paidAt: '2026-11-26T08:00:00.000Z' },
      orderId: 'INV-999',
    });

    assert.match(msg, /Ni\*\*\*/);
    assert.match(msg, /@us\*\*\*/);
    assert.match(msg, /721\*\*\*67/);
    assert.match(msg, /INV-999/);
    assert.match(msg, /\$1\.00 USD/);
    assert.doesNotMatch(msg, /users_your_baby/);
    assert.doesNotMatch(msg, /7218162967/);
  });

  it('sends receipt to NIKA sevice (-1005971383525) and handles errors safely', async () => {
    const sent = [];
    const mockTelegram = {
      sendMessage: async (chatId, text, extra) => {
        sent.push({ chatId, text, extra });
      },
    };

    const okResult = await sendPaymentReceiptToServiceChannel(
      {
        user: { name: 'Sokha', username: 'sokha99', telegramId: '123456789' },
        payment: { planType: 'LIFETIME', amount: 5 },
        orderId: 'INV-LIFE-1',
      },
      mockTelegram
    );

    assert.equal(okResult.success, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].chatId, SERVICE_CHANNEL_ID);
    assert.match(sent[0].text, /So\*\*\*/);

    const failTelegram = {
      sendMessage: async () => {
        throw new Error('Bot is not admin');
      },
    };
    const failResult = await sendPaymentReceiptToServiceChannel(
      { user: { name: 'Test', telegramId: '123456' }, payment: { planType: 'MONTHLY', amount: 1 } },
      failTelegram
    );
    assert.equal(failResult.success, false);
  });

  it('posts video title, thumbnail, and description to NIKA free (-1006016542925)', async () => {
    const photos = [];
    const mockTelegram = {
      sendPhoto: async (chatId, photo, extra) => {
        photos.push({ chatId, photo, extra });
      },
    };

    const res = await postVideoToFreeChannel(
      {
        videoTitle: 'Free Demo Video',
        videoThumbnail: 'https://example.com/thumb.jpg',
        description: 'Watch this free preview!',
      },
      mockTelegram
    );

    assert.equal(res.success, true);
    assert.equal(res.method, 'photo');
    assert.equal(photos[0].chatId, FREE_CHANNEL_ID);
    assert.equal(photos[0].photo, 'https://example.com/thumb.jpg');
    assert.match(photos[0].extra.caption, /Free Demo Video/);
    assert.match(photos[0].extra.caption, /Watch this free preview!/);
  });

  it('falls back to sendMessage when sendPhoto fails on NIKA free', async () => {
    const messages = [];
    const mockTelegram = {
      sendPhoto: async () => {
        throw new Error('Bad photo URL');
      },
      sendMessage: async (chatId, text, extra) => {
        messages.push({ chatId, text, extra });
      },
    };

    const res = await postVideoToFreeChannel(
      {
        videoTitle: 'Fallback Video',
        videoThumbnail: 'https://example.com/broken',
        description: 'Desc here',
      },
      mockTelegram
    );

    assert.equal(res.success, true);
    assert.equal(res.method, 'message');
    assert.equal(messages[0].chatId, FREE_CHANNEL_ID);
    assert.match(messages[0].text, /Fallback Video/);
  });

  it('caches exported invite link for public channels', async () => {
    let calls = 0;
    const mockTelegram = {
      exportChatInviteLink: async () => {
        calls += 1;
        return 'https://t.me/+cachedFreeInvite';
      },
    };

    const link1 = await getPublicChannelLink('-100999888777', mockTelegram);
    const link2 = await getPublicChannelLink('-100999888777', mockTelegram);

    assert.equal(link1, 'https://t.me/+cachedFreeInvite');
    assert.equal(link2, 'https://t.me/+cachedFreeInvite');
    assert.equal(calls, 1);
  });
});
