import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  ensureNonVipRemovedFromVipChats,
  purgeNonVipMembersFromVipChats,
} from '../src/services/paymentService.js';
import { createVipChatMemberGuard } from '../src/handlers/vipChatGuard.js';
import { createProfileHandler } from '../src/handlers/commands/profile.js';
import { createMyChannelHandler } from '../src/handlers/commands/mychannel.js';

describe('VIP Non-Member Purge & chat_member Guard', () => {
  const originalUser = prisma.user;
  const originalChannel = prisma.channel;

  afterEach(() => {
    prisma.user = originalUser;
    prisma.channel = originalChannel;
  });

  it('purgeNonVipMembersFromVipChats removes Free/Expired members and spares admins', async () => {
    prisma.channel = {
      findMany: async () => [{ channelId: '-100999', discussionChatId: '-100888' }],
    };
    prisma.user = {
      findMany: async () => [
        { id: 1, telegramId: '1001' }, // member -> should be removed
        { id: 2, telegramId: '1002' }, // administrator -> should NOT be removed
        { id: 3, telegramId: '1003' }, // left -> should NOT be removed
      ],
    };

    const removedCalls = [];
    const fakeTelegram = {
      getChatMember: async (_chatId, userId) => {
        if (userId === 1001) return { status: 'member' };
        if (userId === 1002) return { status: 'administrator' };
        return { status: 'left' };
      },
    };

    const result = await purgeNonVipMembersFromVipChats({
      telegram: fakeTelegram,
      removeFromVip: async (telegramId) => {
        removedCalls.push(telegramId);
        return { removedChats: 2 };
      },
    });

    assert.deepEqual(result, { checkedUsers: 3, removedUsers: 1 });
    assert.deepEqual(removedCalls, ['1001']);
  });

  it('chat_member guard kicks unauthorized Free user and allows active VIP user', async () => {
    const kicked = [];

    const guardForFree = createVipChatMemberGuard({
      getVipChatIds: async () => ['-100999'],
      checkSubscription: async () => ({ hasAccess: false }),
      removeFromVip: async (telegramId) => {
        kicked.push(telegramId);
        return { removedChats: 1 };
      },
    });

    await guardForFree({
      update: {
        chat_member: {
          chat: { id: -100999 },
          new_chat_member: { status: 'member', user: { id: 777, is_bot: false } },
        },
      },
      telegram: {},
    });
    assert.deepEqual(kicked, [777]);

    // VIP user should NOT be kicked
    await createVipChatMemberGuard({
      getVipChatIds: async () => ['-100999'],
      checkSubscription: async () => ({ hasAccess: true }),
      removeFromVip: async (telegramId) => {
        kicked.push(telegramId);
        return { removedChats: 1 };
      },
    })({
      update: {
        chat_member: {
          chat: { id: -100999 },
          new_chat_member: { status: 'member', user: { id: 888, is_bot: false } },
        },
      },
      telegram: {},
    });
    assert.deepEqual(kicked, [777]);
  });

  it('ensureNonVipRemovedFromVipChats removes member and skips administrator', async () => {
    const removed = [];
    const fakeTelegram = {
      getChatMember: async (_chatId, userId) => {
        if (userId === 1655512983) return { status: 'member' };
        return { status: 'administrator' };
      },
    };

    const resMember = await ensureNonVipRemovedFromVipChats('1655512983', {
      telegram: fakeTelegram,
      getVipChats: async () => ['-100999'],
      removeFromVip: async (tid) => {
        removed.push(tid);
        return { removedChats: 1 };
      },
    });
    assert.deepEqual(resMember, { removed: true, removedChats: 1 });

    const resAdmin = await ensureNonVipRemovedFromVipChats('7218162967', {
      telegram: fakeTelegram,
      getVipChats: async () => ['-100999'],
      removeFromVip: async (tid) => {
        removed.push(tid);
        return { removedChats: 1 };
      },
    });
    assert.deepEqual(resAdmin, { removed: false });
    assert.deepEqual(removed, ['1655512983']);
  });

  it('profile and mychannel handlers trigger immediate non-VIP removal when user has no access', async () => {
    const purgedIds = [];
    const profileHandler = createProfileHandler({
      getOrCreateUser: async () => ({
        user: { id: 1, telegramId: '1655512983', name: 'LAO panha', createdAt: new Date() },
      }),
      checkSubscription: async () => ({ hasAccess: false }),
      getPricing: async () => ({
        monthly: { effectivePrice: 4 },
        lifetime: { effectivePrice: 15 },
      }),
      ensureNonVipRemoved: async (tid) => {
        purgedIds.push(`profile:${tid}`);
      },
    });
    await profileHandler({
      from: { id: 1655512983, first_name: 'LAO panha' },
      reply: async () => {},
      replyWithHTML: async () => {},
    });

    const myChannelHandler = createMyChannelHandler({
      checkSubscription: async () => ({ hasAccess: false }),
      fetchFreeChannelLinks: async () => ({}),
      ensureNonVipRemoved: async (tid) => {
        purgedIds.push(`mychannel:${tid}`);
      },
    });
    await myChannelHandler({
      from: { id: 1655512983, first_name: 'LAO panha' },
      reply: async () => {},
    });

    assert.deepEqual(purgedIds, ['profile:1655512983', 'mychannel:1655512983']);
  });
});
