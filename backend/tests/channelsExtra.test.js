import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  maskText,
  buildServiceReceiptMessage,
  sendPaymentReceiptToServiceChannel,
  postVideoToFreeChannel,
  postVideoToTargets,
  updateTelegramVideoPosts,
  deleteTelegramVideoPosts,
  deleteTelegramEpisodeComments,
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
        sendAs: 'PHOTO',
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
        sendAs: 'PHOTO',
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

  it('converts base64 data URL thumbnail into Buffer source for sendDocument by default', async () => {
    const docs = [];
    const mockTelegram = {
      sendDocument: async (chatId, doc, extra) => {
        docs.push({ chatId, doc, extra });
        return { message_id: 555 };
      },
    };

    const res = await postVideoToFreeChannel(
      {
        videoTitle: 'Uploaded Image Video',
        videoThumbnail: 'data:image/png;base64,iVBORw0KGgo=',
        description: 'Direct upload',
      },
      mockTelegram
    );

    assert.equal(res.success, true);
    assert.equal(res.method, 'document');
    assert.equal(res.messageId, 555);
    assert.ok(Buffer.isBuffer(docs[0].doc.source));
    assert.equal(docs[0].doc.filename, 'thumbnail.png');
  });

  describe('postVideoToTargets & Telegram edit/delete sync', () => {
    const origChannel = prisma.channel;
    const origUser = prisma.user;

    afterEach(() => {
      prisma.channel = origChannel;
      prisma.user = origUser;
    });

    it('posts video to FREE, VIP, BACKUP channels and Bot users as document, but never SERVICE channel', async () => {
      const sentTargets = [];
      prisma.channel = {
        findMany: async () => [
          { name: 'VIP', role: 'VIP', channelId: '-100111' },
          { name: 'Free', role: 'FREE', channelId: '-100222' },
          { name: 'Backup', role: 'BACKUP', channelId: '-100333' },
          { name: 'Service', role: 'SERVICE', channelId: '-100444' },
        ],
      };
      prisma.user = {
        findMany: async () => [{ id: 1, telegramId: '777888' }],
      };

      let msgSeq = 100;
      const mockTelegram = {
        sendDocument: async (chatId) => {
          sentTargets.push(chatId);
          msgSeq += 1;
          return { message_id: msgSeq };
        },
      };

      const result = await postVideoToTargets(
        {
          videoTitle: 'Multi Target Video',
          videoThumbnail: 'https://example.com/v.jpg',
          description: 'Test',
          targets: { bot: true, free: true, vip: true, backup: true },
        },
        mockTelegram
      );

      assert.deepEqual(sentTargets, ['-100111', '-100222', '-100333', '777888']);
      assert.equal(sentTargets.includes('-100444'), false);
      assert.deepEqual(result.postedChannels, ['VIP', 'FREE', 'BACKUP']);
      assert.equal(result.botSentCount, 1);
      assert.equal(result.sentPosts.length, 4);
    });

    it('updates and deletes sent Telegram posts when editing or deleting video', async () => {
      const editedCaptions = [];
      const editedMedia = [];
      const deletedMessages = [];

      const mockTelegram = {
        editMessageCaption: async (chatId, msgId, _inline, caption) => {
          editedCaptions.push({ chatId, msgId, caption });
        },
        editMessageMedia: async (chatId, msgId, _inline, media) => {
          editedMedia.push({ chatId, msgId, media });
        },
        deleteMessage: async (chatId, msgId) => {
          deletedMessages.push({ chatId, msgId });
        },
      };

      const sentPosts = [
        { chatId: '-100111', messageId: 101, method: 'document', targetType: 'channel' },
        { chatId: '777888', messageId: 102, method: 'document', targetType: 'bot' },
      ];

      const captionSync = await updateTelegramVideoPosts(
        {
          sentPosts,
          videoTitle: 'New Title',
          videoThumbnail: 'https://example.com/v.jpg',
          description: 'New Desc',
          mediaChanged: false,
        },
        mockTelegram
      );
      assert.equal(captionSync.updatedCount, 2);
      assert.equal(editedCaptions.length, 2);
      assert.match(editedCaptions[0].caption, /New Title/);

      const mediaSync = await updateTelegramVideoPosts(
        {
          sentPosts,
          videoTitle: 'New Title',
          videoThumbnail: 'https://example.com/v2.jpg',
          description: 'New Desc',
          mediaChanged: true,
        },
        mockTelegram
      );
      assert.equal(mediaSync.updatedCount, 2);
      assert.equal(editedMedia.length, 2);
      assert.equal(editedMedia[0].media.type, 'document');

      const delSync = await deleteTelegramVideoPosts(sentPosts, mockTelegram);
      assert.equal(delSync.deletedCount, 2);
      assert.deepEqual(deletedMessages, [
        { chatId: '-100111', msgId: 101 },
        { chatId: '777888', msgId: 102 },
      ]);
    });

    it('treats "message is not modified" as success when editing video posts', async () => {
      const mockTelegram = {
        editMessageCaption: async () => {
          throw new Error('400: Bad Request: message is not modified: specified new message content and reply markup are exactly the same');
        },
      };

      const res = await updateTelegramVideoPosts(
        {
          sentPosts: [{ chatId: '-100111', messageId: 101, method: 'document' }],
          videoTitle: 'Same Title',
          videoThumbnail: 'https://example.com/v.jpg',
          description: 'Same Desc',
          mediaChanged: false,
        },
        mockTelegram
      );

      assert.equal(res.updatedCount, 1);
      assert.equal(res.failedCount, 0);
    });

    it('deletes episode comments from Telegram discussion groups when deleting video or EP', async () => {
      const deleted = [];
      const mockTelegram = {
        deleteMessage: async (chatId, msgId) => {
          deleted.push({ chatId, msgId });
          return true;
        },
      };

      const res = await deleteTelegramEpisodeComments(
        [
          {
            id: 1,
            postedComments: [
              { discussionChatId: '-100999', commentMessageId: 501, role: 'VIP' },
              { discussionChatId: '-100888', commentMessageId: 502, role: 'FREE' },
              { discussionChatId: '-100999', commentMessageId: 501, role: 'VIP' },
            ],
          },
        ],
        mockTelegram
      );

      assert.equal(res.deletedCount, 2);
      assert.equal(res.failedCount, 0);
      assert.deepEqual(deleted, [
        { chatId: '-100999', msgId: 501 },
        { chatId: '-100888', msgId: 502 },
      ]);
    });
  });
});
