import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  claimFreeTrial,
  expireFreeTrials,
  expireSubscriptions,
  hasUsedFreeTrial,
} from '../src/services/paymentService.js';
import { createBannedUserMiddleware } from '../src/middlewares/bannedUser.js';
import {
  createStartHandler,
  createFreeTrialButtonHandler,
  freeTrialEndedButtonHandler,
} from '../src/handlers/commands/start.js';

describe('Free Trial (1-day / 1-time per user)', () => {
  const originalUser = prisma.user;
  const originalSubscription = prisma.subscription;
  const originalChannel = prisma.channel;

  afterEach(() => {
    prisma.user = originalUser;
    prisma.subscription = originalSubscription;
    prisma.channel = originalChannel;
  });

  it('hasUsedFreeTrial returns used=true when user has a TRIAL subscription', async () => {
    prisma.user = {
      findUnique: async () => ({
        id: 10,
        subscriptions: [{ id: 5, status: 'EXPIRED', expireDate: new Date() }],
      }),
    };
    const res = await hasUsedFreeTrial('12345');
    assert.equal(res.used, true);
    assert.equal(res.trial.id, 5);
  });

  it('claimFreeTrial grants 24h TRIAL subscription once and rejects second claim', async () => {
    let createdData = null;
    let sentInvitePlan = null;
    const now = new Date('2026-12-03T10:00:00.000Z');

    prisma.subscription = {
      findFirst: async () => null,
      create: async ({ data }) => {
        createdData = data;
        return { id: 99, ...data };
      },
    };

    const first = await claimFreeTrial(
      { id: 777, first_name: 'Tester' },
      {
        now,
        getOrCreateUser: async () => ({ user: { id: 42 }, isNew: false }),
        checkSubscription: async () => ({ hasAccess: false }),
        sendInvite: async (_tid, planType) => {
          sentInvitePlan = planType;
          return { success: true, inviteLink: 'https://t.me/+trial123' };
        },
      }
    );

    assert.equal(first.ok, true);
    assert.equal(createdData.planType, 'TRIAL');
    assert.equal(createdData.status, 'ACTIVE');
    assert.equal(
      createdData.expireDate.getTime() - now.getTime(),
      24 * 60 * 60 * 1000
    );
    assert.equal(sentInvitePlan, 'TRIAL');

    prisma.subscription = {
      findFirst: async () => ({ id: 99, planType: 'TRIAL', status: 'EXPIRED' }),
    };
    const second = await claimFreeTrial(
      { id: 777, first_name: 'Tester' },
      {
        now,
        getOrCreateUser: async () => ({ user: { id: 42 }, isNew: false }),
        checkSubscription: async () => ({ hasAccess: false }),
      }
    );
    assert.equal(second.ok, false);
    assert.equal(second.reason, 'ALREADY_USED');
  });

  it('claimFreeTrial blocks concurrent double-clicks for the same user with IN_PROGRESS', async () => {
    let createCount = 0;
    let releaseCheck;
    const gate = new Promise((resolve) => {
      releaseCheck = resolve;
    });

    prisma.subscription = {
      findFirst: async () => null,
      create: async ({ data }) => {
        createCount += 1;
        return { id: 100, ...data };
      },
    };

    const opts = {
      now: new Date('2026-12-03T10:00:00.000Z'),
      getOrCreateUser: async () => ({ user: { id: 42 }, isNew: false }),
      checkSubscription: async () => {
        await gate;
        return { hasAccess: false };
      },
      sendInvite: async () => ({ success: true, inviteLink: 'https://t.me/+trial' }),
    };

    const p1 = claimFreeTrial({ id: 888, first_name: 'FastClicker' }, opts);
    await new Promise((r) => setTimeout(r, 10));
    const p2 = claimFreeTrial({ id: 888, first_name: 'FastClicker' }, opts);

    releaseCheck();
    const [r1, r2] = await Promise.all([p1, p2]);

    assert.equal(createCount, 1);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, 'IN_PROGRESS');
  });

  it('expireFreeTrials marks expired trials EXPIRED, removes user from VIP chats, and notifies user', async () => {
    const banned = [];
    const unbanned = [];
    const sentMessages = [];
    let updatedWhere = null;

    prisma.subscription = {
      findMany: async () => [
        { id: 11, userId: 42, user: { id: 42, telegramId: '777' } },
      ],
      updateMany: async ({ where }) => {
        updatedWhere = where;
        return { count: 1 };
      },
      findFirst: async () => null,
    };

    prisma.channel = {
      findMany: async () => [
        { channelId: '-100111', discussionChatId: '-100222' },
      ],
    };

    const fakeTelegram = {
      banChatMember: async (chatId, userId) => banned.push({ chatId, userId }),
      unbanChatMember: async (chatId, userId) => unbanned.push({ chatId, userId }),
      sendMessage: async (chatId, text) => sentMessages.push({ chatId, text }),
    };

    const result = await expireFreeTrials({
      now: new Date('2026-12-04T10:00:00.000Z'),
      telegram: fakeTelegram,
    });

    assert.deepEqual(result, { expiredCount: 1, removedCount: 1 });
    assert.deepEqual(updatedWhere.id.in, [11]);
    assert.deepEqual(
      banned.map((b) => b.chatId),
      ['-100111', '-100222']
    );
    assert.deepEqual(
      unbanned.map((u) => u.chatId),
      ['-100111', '-100222']
    );
    assert.equal(sentMessages.length, 1);
    assert.match(sentMessages[0].text, /Free Trial ១ ថ្ងៃរបស់អ្នកបានបញ្ចប់ហើយ/);
  });

  it('start handler shows Free Trial button before use and Free Trial End after use', async () => {
    const makeCtx = () => {
      const replies = [];
      return {
        replies,
        ctx: {
          from: { id: 555, first_name: 'Sok' },
          reply: async (text, extra) => replies.push({ text, extra }),
        },
      };
    };

    const freshStart = createStartHandler({
      getOrCreateUser: async () => ({ user: { id: 1 }, isNew: true }),
      checkSubscription: async () => ({ hasAccess: false }),
      checkFreeTrial: async () => ({ used: false }),
      fetchFreeChannelLinks: async () => ({}),
    });
    const first = makeCtx();
    await freshStart(first.ctx);
    const firstRow = first.replies[1].extra.reply_markup.inline_keyboard[2];
    assert.equal(firstRow.length, 1);
    assert.equal(firstRow[0].callback_data, 'btn_free_trial');
    assert.match(firstRow[0].text, /សាកល្បង VIP ឥតគិតថ្លៃ \(1 ថ្ងៃ\)/);

    const usedStart = createStartHandler({
      getOrCreateUser: async () => ({ user: { id: 1 }, isNew: false }),
      checkSubscription: async () => ({ hasAccess: false }),
      checkFreeTrial: async () => ({ used: true }),
      fetchFreeChannelLinks: async () => ({}),
    });
    const second = makeCtx();
    await usedStart(second.ctx);
    const secondRow = second.replies[1].extra.reply_markup.inline_keyboard[2];
    assert.equal(secondRow.length, 1);
    assert.equal(secondRow[0].callback_data, 'btn_free_trial_ended');
    assert.match(secondRow[0].text, /Free Trial បានបញ្ចប់ហើយ/);
  });

  it('free trial callback handlers respond cleanly for claimed and ended states', async () => {
    const cbCalls = [];
    const replies = [];
    const ctx = {
      from: { id: 555, first_name: 'Sok' },
      answerCbQuery: async (msg, opts) => cbCalls.push({ msg, opts }),
      reply: async (text, extra) => replies.push({ text, extra }),
    };

    const claimHandler = createFreeTrialButtonHandler({
      claimTrial: async () => ({
        ok: true,
        expireDate: new Date('2026-12-04T10:00:00.000Z'),
      }),
    });
    await claimHandler(ctx);
    assert.equal(cbCalls.length, 1);
    assert.match(replies[0].text, /Free Trial ១ ថ្ងៃត្រូវបានបើកដំណើរការ/);

    await freeTrialEndedButtonHandler(ctx);
    assert.equal(cbCalls.length, 2);
    assert.match(replies[1].text, /Free Trial ១ ថ្ងៃរបស់អ្នកបានបញ្ចប់ហើយ/);
  });

  it('expireSubscriptions auto-removes expired MONTHLY users and updates UserState', async () => {
    const banned = [];
    const sentMessages = [];
    let upsertedState = null;
    const origUserState = prisma.userState;

    prisma.subscription = {
      findMany: async () => [
        { id: 21, userId: 88, user: { id: 88, telegramId: '888' } },
      ],
      updateMany: async () => ({ count: 1 }),
      findFirst: async () => null,
    };
    prisma.channel = {
      findMany: async () => [{ channelId: '-100333', discussionChatId: null }],
    };
    prisma.userState = {
      upsert: async ({ create }) => {
        upsertedState = create;
        return create;
      },
    };

    try {
      const result = await expireSubscriptions({
        now: new Date('2026-12-05T00:00:00.000Z'),
        telegram: {
          banChatMember: async (chatId, userId) => banned.push({ chatId, userId }),
          unbanChatMember: async () => {},
          sendMessage: async (chatId, text) => sentMessages.push({ chatId, text }),
        },
      });

      assert.deepEqual(result, { expiredCount: 1, removedCount: 1 });
      assert.equal(banned.length, 1);
      assert.equal(banned[0].chatId, '-100333');
      assert.equal(upsertedState.currentState, 'VIP_EXPIRED');
      assert.match(sentMessages[0].text, /VIP Monthly របស់អ្នកបានផុតកំណត់ហើយ/);
    } finally {
      prisma.userState = origUserState;
    }
  });

  it('bannedUserMiddleware blocks banned users in private chat and passes non-banned users', async () => {
    let nextCalled = 0;
    const replies = [];
    const cbAlerts = [];

    const bannedMw = createBannedUserMiddleware({
      db: {
        user: {
          findUnique: async () => ({ isBanned: true }),
        },
      },
    });

    await bannedMw(
      {
        chat: { type: 'private' },
        from: { id: 123 },
        reply: async (text) => replies.push(text),
      },
      async () => {
        nextCalled += 1;
      }
    );
    assert.equal(nextCalled, 0);
    assert.equal(replies.length, 1);
    assert.match(replies[0], /Banned/);

    await bannedMw(
      {
        chat: { type: 'private' },
        from: { id: 123 },
        callbackQuery: { id: 'cb1' },
        answerCbQuery: async (msg) => cbAlerts.push(msg),
      },
      async () => {
        nextCalled += 1;
      }
    );
    assert.equal(nextCalled, 0);
    assert.equal(cbAlerts.length, 1);

    const activeMw = createBannedUserMiddleware({
      db: {
        user: {
          findUnique: async () => ({ isBanned: false }),
        },
      },
    });
    await activeMw(
      {
        chat: { type: 'private' },
        from: { id: 124 },
      },
      async () => {
        nextCalled += 1;
      }
    );
    assert.equal(nextCalled, 1);
  });
});
