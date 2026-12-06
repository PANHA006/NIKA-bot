import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import {
  migrateSubscribersToNewChannel,
  recoverChannelByRole,
} from '../src/services/channelRecovery.js';

describe('Channel Recovery Improvements (Deduplicate + Auto Discussion Chat)', () => {
  const originalSub = prisma.subscription;
  const originalChannel = prisma.channel;
  const originalCreateInvite = bot.telegram.createChatInviteLink;
  const originalSendMessage = bot.telegram.sendMessage;
  const originalGetChat = bot.telegram.getChat;

  afterEach(() => {
    prisma.subscription = originalSub;
    prisma.channel = originalChannel;
    bot.telegram.createChatInviteLink = originalCreateInvite;
    bot.telegram.sendMessage = originalSendMessage;
    bot.telegram.getChat = originalGetChat;
  });

  it('migrateSubscribersToNewChannel deduplicates users with multiple active subscriptions and picks highest plan', async () => {
    prisma.subscription = {
      findMany: async () => [
        {
          planType: 'TRIAL',
          user: { telegramId: '101', name: 'Sok' },
        },
        {
          planType: 'LIFETIME',
          user: { telegramId: '101', name: 'Sok' },
        },
        {
          planType: 'MONTHLY',
          user: { telegramId: '102', name: 'Dara' },
        },
      ],
    };

    const sentMessages = [];
    bot.telegram.createChatInviteLink = async (chatId) => ({
      invite_link: `https://t.me/+inv_${chatId}`,
    });
    bot.telegram.sendMessage = async (telegramId, text) => {
      sentMessages.push({ telegramId: String(telegramId), text });
    };

    const result = await migrateSubscribersToNewChannel('-100777');
    assert.deepEqual(result, { totalActive: 2, sentCount: 2, failedCount: 0 });
    assert.equal(sentMessages.length, 2);
    assert.match(sentMessages.find((m) => m.telegramId === '101').text, /\(LIFETIME\)/);
  });

  it('recoverChannelByRole auto-detects and stores linked_chat_id as discussionChatId', async () => {
    let savedData = null;
    prisma.channel = {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => null,
      create: async (args) => {
        savedData = args.data;
        return args.data;
      },
    };
    bot.telegram.getChat = async () => ({ id: -100888, linked_chat_id: -100999 });

    const res = await recoverChannelByRole({
      targetRole: 'VIP',
      newChannelId: '-100888',
      asyncMigration: true,
    });

    assert.equal(res.newChannelId, '-100888');
    assert.equal(res.migrationQueued, true);
    assert.equal(savedData.discussionChatId, '-100999');
  });
});
