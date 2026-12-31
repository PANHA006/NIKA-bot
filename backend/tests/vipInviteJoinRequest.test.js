import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import { createOneTimeInviteLink } from '../src/services/channelRecovery.js';
import { createVipJoinRequestHandler } from '../src/handlers/vipJoinRequest.js';

describe('VIP Join-Request Invite Link Spec (creates_join_request)', () => {
  const originalVipInviteLink = prisma.vipInviteLink;
  const originalGetChatMember = bot.telegram.getChatMember;
  const originalUnbanChatMember = bot.telegram.unbanChatMember;
  const originalCreateChatInviteLink = bot.telegram.createChatInviteLink;

  beforeEach(() => {
    prisma.vipInviteLink = {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 1, ...data }),
    };
  });

  afterEach(() => {
    prisma.vipInviteLink = originalVipInviteLink;
    bot.telegram.getChatMember = originalGetChatMember;
    bot.telegram.unbanChatMember = originalUnbanChatMember;
    bot.telegram.createChatInviteLink = originalCreateChatInviteLink;
  });

  it('unbans kicked user and creates creates_join_request link without member_limit', async () => {
    const unbanned = [];
    let capturedOpts = null;

    bot.telegram.getChatMember = async () => ({ status: 'kicked' });
    bot.telegram.unbanChatMember = async (chatId, uid, opts) => {
      unbanned.push({ chatId, uid, opts });
    };
    bot.telegram.createChatInviteLink = async (_chatId, opts) => {
      capturedOpts = opts;
      return { invite_link: 'https://t.me/+JoinReq123' };
    };

    const res = await createOneTimeInviteLink({
      channelId: '-1005691131194',
      telegramId: '123456',
      expireHours: 24,
    });

    assert.equal(res.success, true);
    assert.equal(res.inviteLink, 'https://t.me/+JoinReq123');
    assert.equal(unbanned.length, 1);
    assert.deepEqual(unbanned[0].opts, { only_if_banned: true });
    assert.equal(capturedOpts.creates_join_request, true);
    assert.equal(capturedOpts.member_limit, undefined);
    assert.equal(capturedOpts.name, 'vip_123456');
  });

  it('reuses existing unused link within 60s instead of creating a duplicate', async () => {
    let createCalls = 0;
    prisma.vipInviteLink.findFirst = async () => ({
      inviteLink: 'https://t.me/+ExistingUnused',
      used: false,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    bot.telegram.getChatMember = async () => ({ status: 'left' });
    bot.telegram.createChatInviteLink = async () => {
      createCalls += 1;
      return { invite_link: 'https://t.me/+ShouldNotCreate' };
    };

    const res = await createOneTimeInviteLink({
      channelId: '-1005691131194',
      telegramId: '77777',
    });

    assert.equal(res.success, true);
    assert.equal(res.reused, true);
    assert.equal(res.inviteLink, 'https://t.me/+ExistingUnused');
    assert.equal(createCalls, 0);
  });

  it('approves valid owner chat_join_request, marks link used, and revokes link', async () => {
    const approved = [];
    const revoked = [];
    let markedUsed = false;

    const fakeDb = {
      vipInviteLink: {
        findUnique: async () => ({
          inviteLink: 'https://t.me/+ValidLink',
          channelId: '-1005691131194',
          telegramId: '11111',
          used: false,
          expiresAt: new Date(Date.now() + 3600_000),
        }),
        updateMany: async ({ data }) => {
          if (data.used === true) markedUsed = true;
          return { count: 1 };
        },
      },
    };

    const handler = createVipJoinRequestHandler({
      getVipChatIds: async () => ['-1005691131194'],
      checkSubscription: async () => ({ hasAccess: true, planType: 'MONTHLY' }),
      db: fakeDb,
    });

    await handler({
      chatJoinRequest: {
        chat: { id: -1005691131194 },
        from: { id: 11111, is_bot: false },
        invite_link: { invite_link: 'https://t.me/+ValidLink' },
      },
      telegram: {
        approveChatJoinRequest: async (chatId, uid) => approved.push({ chatId, uid }),
        revokeChatInviteLink: async (chatId, link) => revoked.push({ chatId, link }),
      },
    });

    assert.equal(approved.length, 1);
    assert.equal(approved[0].uid, 11111);
    assert.equal(markedUsed, true);
    assert.equal(revoked.length, 1);
    assert.equal(revoked[0].link, 'https://t.me/+ValidLink');
  });

  it('declines shared link when User B uses User A invite link', async () => {
    const declined = [];
    const sentDms = [];

    const fakeDb = {
      vipInviteLink: {
        findUnique: async () => ({
          inviteLink: 'https://t.me/+UserALink',
          channelId: '-1005691131194',
          telegramId: '11111',
          used: false,
          expiresAt: new Date(Date.now() + 3600_000),
        }),
      },
    };

    const handler = createVipJoinRequestHandler({
      getVipChatIds: async () => ['-1005691131194'],
      checkSubscription: async () => ({ hasAccess: true, planType: 'MONTHLY' }),
      db: fakeDb,
    });

    await handler({
      chatJoinRequest: {
        chat: { id: -1005691131194 },
        from: { id: 22222, is_bot: false },
        invite_link: { invite_link: 'https://t.me/+UserALink' },
      },
      telegram: {
        declineChatJoinRequest: async (chatId, uid) => declined.push({ chatId, uid }),
        sendMessage: async (uid, text) => sentDms.push({ uid, text }),
      },
    });

    assert.equal(declined.length, 1);
    assert.equal(declined[0].uid, 22222);
    assert.equal(sentDms.length, 1);
    assert.match(sentDms[0].text, /ជារបស់អ្នកផ្សេង/);
  });
});
