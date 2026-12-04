import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTtlCache } from '../src/infrastructure/cache/inMemoryTtlCache.js';
import { createFulfillActivatedPaymentUseCase } from '../src/application/use-cases/fulfillActivatedPayment.js';
import { createRecoverChannelUseCase } from '../src/application/use-cases/recoverChannel.js';
import { createCreateVideoUseCase } from '../src/application/use-cases/createVideo.js';

describe('Clean Architecture Phase 2/3 — Infrastructure & Application Use Cases', () => {
  it('inMemoryTtlCache stores values, expires after TTL, and deletes cleanly', async () => {
    const cache = createTtlCache({ defaultTtlMs: 20 });
    cache.set('u1', true);
    assert.equal(cache.get('u1'), true);
    assert.equal(cache.size(), 1);

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(cache.get('u1'), undefined);
    assert.equal(cache.size(), 0);
  });

  it('fulfillActivatedPaymentUseCase clears state, sends invite, and dispatches both receipts', async () => {
    const calls = [];
    const useCase = createFulfillActivatedPaymentUseCase({
      userRepo: {
        findById: async (id) => (id === 10 ? { id: 10, telegramId: '777', name: 'Nika' } : null),
      },
      stateStore: {
        clearPendingOrder: async (userId, nextState) => {
          calls.push(['clearPendingOrder', userId, nextState]);
        },
      },
      notifier: {
        sendInviteLink: async (tgId, planType, orderId) => {
          calls.push(['sendInviteLink', tgId, planType, orderId]);
          return { success: true, inviteLink: 'https://t.me/+vip123' };
        },
        sendServiceReceipt: async ({ orderId }) => {
          calls.push(['sendServiceReceipt', orderId]);
        },
        sendUserReceipt: async ({ orderId, inviteLink }) => {
          calls.push(['sendUserReceipt', orderId, inviteLink]);
        },
      },
    });

    const missing = await useCase({
      userId: 999,
      payment: { planType: 'MONTHLY' },
      subscription: null,
      orderId: 'INV-MISS',
    });
    assert.deepEqual(missing, { fulfilled: false, reason: 'user_not_found' });

    const ok = await useCase({
      userId: 10,
      payment: { planType: 'MONTHLY' },
      subscription: { expireDate: null },
      orderId: 'INV-10',
    });
    assert.deepEqual(ok, { fulfilled: true, inviteLink: 'https://t.me/+vip123' });
    assert.deepEqual(calls, [
      ['clearPendingOrder', 10, 'VIP_ACTIVE'],
      ['sendInviteLink', '777', 'MONTHLY', 'INV-10'],
      ['sendServiceReceipt', 'INV-10'],
      ['sendUserReceipt', 'INV-10', 'https://t.me/+vip123'],
    ]);
  });

  it('recoverChannelUseCase queues VIP migration & video sync when queue is ready', async () => {
    const queued = [];
    const useCase = createRecoverChannelUseCase({
      recoverChannel: async ({ targetRole, newChannelId, asyncMigration }) => ({
        role: targetRole,
        newChannelId,
        migrationQueued: asyncMigration,
      }),
      isQueueReady: () => true,
      enqueueMigration: async (p) => queued.push(['migrate', p.newChannelId]),
      enqueueVideoSync: async (p) => {
        queued.push(['sync', p.channelId, p.role]);
        return 'job-1';
      },
      fallbackRepost: async () => {},
    });

    const out = await useCase({ targetRole: 'VIP', newChannelId: '-100777', repostVideos: true });
    assert.equal(out.videoSyncQueued, true);
    assert.deepEqual(queued, [
      ['migrate', '-100777'],
      ['sync', '-100777', 'VIP'],
    ]);
  });

  it('createVideoUseCase enforces bot:false and normalizes status', async () => {
    let postedTargets = null;
    let postedStatus = null;
    const useCase = createCreateVideoUseCase({
      uploadMedia: async (url) => ({ url }),
      createThumbnailRecord: async (data) => ({ id: 42, ...data }),
      syncEpisodes: async () => [],
      postToTargets: async (payload) => {
        postedTargets = payload.targets;
        postedStatus = payload.status;
        return { postedChannels: ['VIP'], failedChannels: [], botSentCount: 0, botFailedCount: 0, sentPosts: [] };
      },
    });

    const out = await useCase({
      videoTitle: 'Title',
      videoThumbnail: 'https://example.com/a.jpg',
      status: 'complete',
      postTargets: { bot: true, free: true, vip: true, backup: false },
    });

    assert.equal(out.channelPosted, true);
    assert.equal(postedStatus, 'COMPLETE');
    assert.equal(postedTargets.bot, false);
    assert.equal(postedTargets.free, true);
  });
});
