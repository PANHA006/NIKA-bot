import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearBannedUserCache,
  createBannedUserMiddleware,
} from '../src/middlewares/bannedUser.js';
import {
  buildVideoCaption,
  deleteTelegramVideoPosts,
  postVideoToTargets,
  updateTelegramVideoPosts,
} from '../src/services/videoPosting.js';
import {
  buildServiceReceiptMessage,
  buildUserReceiptMessage,
  sendPaymentReceiptToServiceChannel,
  sendPaymentReceiptToUser,
} from '../src/services/channelService.js';
import { jobQueue } from '../src/services/jobQueue.js';

describe('Scalability hardening for 1000+ users', () => {
  beforeEach(() => {
    clearBannedUserCache();
  });

  it('bannedUserMiddleware caches DB lookup within TTL and clears on invalidation', async () => {
    let dbCalls = 0;
    let bannedFlag = false;
    const mockDb = {
      user: {
        findUnique: async () => {
          dbCalls += 1;
          return { isBanned: bannedFlag };
        },
      },
    };

    const mw = createBannedUserMiddleware({ db: mockDb, ttlMs: 30_000 });
    let nextCalls = 0;
    const ctx = {
      chat: { type: 'private' },
      from: { id: 12345 },
      reply: async () => {},
    };

    await mw(ctx, async () => {
      nextCalls += 1;
    });
    await mw(ctx, async () => {
      nextCalls += 1;
    });

    assert.equal(dbCalls, 1, 'second call should hit in-memory cache');
    assert.equal(nextCalls, 2);

    // Simulate admin banning user and clearing cache
    bannedFlag = true;
    clearBannedUserCache('12345');

    let replied = false;
    await mw(
      {
        ...ctx,
        reply: async () => {
          replied = true;
        },
      },
      async () => {
        nextCalls += 1;
      }
    );

    assert.equal(dbCalls, 2, 'cache invalidation should re-query DB');
    assert.equal(replied, true);
    assert.equal(nextCalls, 2, 'banned user must not reach next()');
  });

  it('updateTelegramVideoPosts retries on Telegram 429 flood-wait', async () => {
    let attempts = 0;
    const mockTelegram = {
      exportChatInviteLink: async () => 'https://t.me/test',
      editMessageCaption: async () => {
        attempts += 1;
        if (attempts === 1) {
          const err = new Error('429: Too Many Requests: retry after 0');
          err.response = { error_code: 429, parameters: { retry_after: 0 } };
          throw err;
        }
      },
    };

    const res = await updateTelegramVideoPosts(
      {
        sentPosts: [{ chatId: '100', messageId: 1, method: 'document' }],
        videoTitle: 'Test',
        videoThumbnail: 'https://example.com/a.jpg',
        description: 'Desc',
        delayMs: 0,
      },
      mockTelegram
    );

    assert.equal(attempts, 2);
    assert.equal(res.updatedCount, 1);
    assert.equal(res.failedCount, 0);
  });

  it('deleteTelegramVideoPosts retries on Telegram 429 flood-wait', async () => {
    let attempts = 0;
    const mockTelegram = {
      deleteMessage: async () => {
        attempts += 1;
        if (attempts === 1) {
          const err = new Error('429: Too Many Requests: retry after 0');
          err.response = { error_code: 429, parameters: { retry_after: 0 } };
          throw err;
        }
      },
    };

    const res = await deleteTelegramVideoPosts(
      [{ chatId: '100', messageId: 1 }],
      mockTelegram,
      { delayMs: 0 }
    );

    assert.equal(attempts, 2);
    assert.equal(res.deletedCount, 1);
    assert.equal(res.failedCount, 0);
  });

  it('jobQueue exposes enqueueVideoUpdate, enqueueVideoDelete, and enqueueChannelMigration', () => {
    assert.equal(typeof jobQueue.enqueueVideoUpdate, 'function');
    assert.equal(typeof jobQueue.enqueueVideoDelete, 'function');
    assert.equal(typeof jobQueue.enqueueChannelMigration, 'function');
  });

  it('postVideoToTargets defaults to channel-only (bot: false)', async () => {
    const res = await postVideoToTargets(
      {
        videoTitle: 'Channel Only Video',
        videoThumbnail: 'https://example.com/thumb.jpg',
        description: 'Desc',
      },
      {
        getMe: async () => ({ username: 'nika_test_bot' }),
        exportChatInviteLink: async () => 'https://t.me/test',
        sendDocument: async () => ({ message_id: 101 }),
      }
    );

    assert.equal(res.botSentCount, 0);
    assert.equal(res.botFailedCount, 0);
  });

  it('redesigned service & user receipts omit blockquote and attach inline buttons', async () => {
    const sent = [];
    const mockTelegram = {
      getMe: async () => ({ username: 'nika_plus_bot' }),
      exportChatInviteLink: async () => 'https://t.me/+testLink',
      sendMessage: async (chatId, text, extra) => {
        sent.push({ chatId, text, extra });
      },
    };
    const user = { name: 'Sokha <VIP>', username: 'sokha', telegramId: '721998867' };
    const payment = { orderId: 'INV-77', planType: 'MONTHLY', amount: 1, transactionRef: 'TX-77' };
    const subscription = { expireDate: new Date('2027-01-01T00:00:00Z') };

    const svcMsg = buildServiceReceiptMessage({ user, payment, orderId: 'INV-77' });
    const usrMsg = buildUserReceiptMessage({ user, payment, subscription, orderId: 'INV-77' });
    assert.doesNotMatch(svcMsg, /<blockquote>/);
    assert.doesNotMatch(usrMsg, /<blockquote>/);
    assert.match(usrMsg, /Sokha &lt;VIP&gt;/);
    assert.match(usrMsg, /INV-77/);
    assert.match(usrMsg, /TX-77/);

    const svcRes = await sendPaymentReceiptToServiceChannel(
      { user, payment, orderId: 'INV-77' },
      mockTelegram,
      '-1005971383525'
    );
    assert.equal(svcRes.success, true);
    const svcRows = sent[0].extra?.reply_markup?.inline_keyboard || [];
    assert.equal(svcRows.length, 1);
    assert.equal(svcRows[0].length, 2);
    assert.equal(svcRows[0][0].text, '🤖 បើក Bot / ទិញ VIP');
    assert.equal(svcRows[0][1].text, '🎬 ចូល Free Channel');

    const usrRes = await sendPaymentReceiptToUser(
      { user, payment, subscription, orderId: 'INV-77', inviteLink: 'https://t.me/+vipOneTime' },
      mockTelegram
    );
    assert.equal(usrRes.success, true);
    const usrRows = sent[1].extra?.reply_markup?.inline_keyboard || [];
    assert.equal(usrRows.length, 3);
    assert.equal(usrRows[0].length, 1);
    assert.equal(usrRows[0][0].text, '🚀 ចូលរួម VIP Channel ឥឡូវនេះ');
    assert.equal(usrRows[0][0].url, 'https://t.me/+vipOneTime');
    assert.equal(usrRows[1].length, 1);
    assert.equal(usrRows[1][0].text, 'ℹ️ ពិនិត្យកាលបរិច្ឆេទសមាជិកភាព');
    assert.equal(usrRows[2].length, 2);
    assert.equal(usrRows[2][0].text, '🧾 NIKA Service (Free)');
    assert.equal(usrRows[2][1].text, '🎬 ចូល Free Channel');
  });

  it('buildVideoCaption renders ONGOING and COMPLETE status labels', () => {
    const ongoing = buildVideoCaption('Movie A', 'Desc', 'ONGOING');
    const complete = buildVideoCaption('Movie A', 'Desc', 'COMPLETE');
    assert.match(ongoing, /Ongoing/);
    assert.match(complete, /Complete/);
  });
});
