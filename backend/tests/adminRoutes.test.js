import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import { checkAllChannelsHealth } from '../src/services/channelService.js';
import { buildPaginationMeta, parsePaginationParams } from '../src/utils/pagination.js';

describe('pagination utility unit tests', () => {
  it('parses defaults and clamps invalid page and limit values', () => {
    assert.deepEqual(parsePaginationParams({}), {
      page: 1,
      limit: 20,
      skip: 0,
      search: '',
    });

    assert.deepEqual(parsePaginationParams({ page: '-5', limit: '999', search: '  nika  ' }), {
      page: 1,
      limit: 100,
      skip: 0,
      search: 'nika',
    });

    assert.deepEqual(parsePaginationParams({ page: '3', limit: '10' }), {
      page: 3,
      limit: 10,
      skip: 20,
      search: '',
    });
  });

  it('builds pagination metadata accurately', () => {
    assert.deepEqual(buildPaginationMeta(1, 20, 0), {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    });

    assert.deepEqual(buildPaginationMeta(2, 10, 25), {
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
    });
  });
});

describe('Admin paginated & searchable routes', () => {
  let server;
  let baseUrl;
  let token;
  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  const originalSendMessage = bot.telegram.sendMessage;
  const originalGetChat = bot.telegram.getChat;
  const originalPrismaModels = {
    user: prisma.user,
    payment: prisma.payment,
    videoThumbnail: prisma.videoThumbnail,
    subscription: prisma.subscription,
    broadcastLog: prisma.broadcastLog,
    channel: prisma.channel,
  };

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'admin-routes-test-secret';
    token = createAdminToken('admin').token;

    const app = createApiApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    bot.telegram.sendMessage = originalSendMessage;
    bot.telegram.getChat = originalGetChat;
    prisma.user = originalPrismaModels.user;
    prisma.payment = originalPrismaModels.payment;
    prisma.videoThumbnail = originalPrismaModels.videoThumbnail;
    prisma.subscription = originalPrismaModels.subscription;
    prisma.broadcastLog = originalPrismaModels.broadcastLog;
    prisma.channel = originalPrismaModels.channel;
    if (originalSecret === undefined) {
      delete process.env.ADMIN_TOKEN_SECRET;
    } else {
      process.env.ADMIN_TOKEN_SECRET = originalSecret;
    }
    if (originalWebhookSecret === undefined) {
      delete process.env.PAYMENT_WEBHOOK_SECRET;
    } else {
      process.env.PAYMENT_WEBHOOK_SECRET = originalWebhookSecret;
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('GET /api/users supports pagination and search', async () => {
    let capturedArgs = null;
    prisma.user = {
      findMany: async (args) => {
        capturedArgs = args;
        return [{ id: 1, telegramId: '12345', name: 'Nika User', username: 'nika' }];
      },
      count: async () => 25,
    };

    const res = await fetch(`${baseUrl}/api/users?page=2&limit=5&search=nika`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.success, true);
    assert.equal(body.data.length, 1);
    assert.deepEqual(body.pagination, { page: 2, limit: 5, total: 25, totalPages: 5 });
    assert.equal(capturedArgs.skip, 5);
    assert.equal(capturedArgs.take, 5);
    assert.equal(capturedArgs.where.OR.length, 3);
  });

  it('GET /api/payment/list supports pagination, search, status filter, and returns summary', async () => {
    let capturedArgs = null;
    prisma.payment = {
      findMany: async (args) => {
        // First call from cleanupExpiredPayments has include.user.select without pagination
        if (args.take === undefined) return [];
        capturedArgs = args;
        return [{ id: 10, orderId: 'ORD-10', amount: 5, status: 'SUCCESS', planType: 'LIFETIME' }];
      },
      count: async () => 12,
      aggregate: async () => ({ _sum: { amount: 25 } }),
      deleteMany: async () => ({ count: 0 }),
    };

    const res = await fetch(`${baseUrl}/api/payment/list?page=1&limit=10&status=SUCCESS&search=ORD`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.success, true);
    assert.deepEqual(body.pagination, { page: 1, limit: 10, total: 12, totalPages: 2 });
    assert.equal(capturedArgs.where.status, 'SUCCESS');
    assert.equal(capturedArgs.where.OR.length, 3);
    assert.deepEqual(body.summary, {
      totalSuccess: 12,
      paymentsToday: 12,
      pendingToday: 12,
      failedToday: 12,
      totalRevenue: 25,
    });
  });

  it('GET /api/thumbnails supports pagination, search, and returns summary', async () => {
    let capturedArgs = null;
    prisma.videoThumbnail = {
      findMany: async (args) => {
        capturedArgs = args;
        return [{ id: 3, videoTitle: 'Demo Video', videoThumbnail: 'https://example.com/a.jpg' }];
      },
      count: async () => 1,
    };

    const res = await fetch(`${baseUrl}/api/thumbnails?page=1&limit=15&search=Demo`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.success, true);
    assert.deepEqual(body.pagination, { page: 1, limit: 15, total: 1, totalPages: 1 });
    assert.deepEqual(body.summary, { totalVideos: 1, videosToday: 1 });
    assert.equal(capturedArgs.where.OR.length, 2);
  });

  it('POST /api/thumbnails validates input and creates thumbnail record', async () => {
    prisma.videoThumbnail = {
      create: async ({ data }) => ({ id: 99, ...data }),
    };

    const badRes = await fetch(`${baseUrl}/api/thumbnails`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ videoTitle: 'Only Title' }),
    });
    assert.equal(badRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/thumbnails`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        videoTitle: 'New Clip',
        videoThumbnail: 'https://example.com/clip.jpg',
        description: 'Test description',
        postToChannel: false,
      }),
    });
    assert.equal(okRes.status, 201);
    const body = await okRes.json();
    assert.equal(body.success, true);
    assert.equal(body.data.videoTitle, 'New Clip');
    assert.equal(body.channelPosted, false);
  });

  it('GET /api/stats uses prisma.payment.aggregate for revenue', async () => {
    prisma.user = { count: async () => 10 };
    prisma.videoThumbnail = { count: async () => 4 };
    prisma.subscription = { count: async () => 3 };
    prisma.payment = {
      aggregate: async () => ({ _sum: { amount: 17.5 }, _count: 5 }),
    };

    const res = await fetch(`${baseUrl}/api/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.totalUsers, 10);
    assert.equal(body.data.vipSubscribers, 3);
    assert.equal(body.data.totalRevenue, 17.5);
    assert.equal(body.data.totalPayments, 5);
  });

  it('GET /api/broadcast/logs supports pagination, search, targetGroup filter, and returns summary', async () => {
    let capturedArgs = null;
    prisma.broadcastLog = {
      findMany: async (args) => {
        capturedArgs = args;
        return [{ id: 1, title: 'Promo', targetGroup: 'VIP', sentCount: 5, failedCount: 0 }];
      },
      count: async () => 14,
      aggregate: async () => ({ _sum: { sentCount: 50, failedCount: 2 } }),
    };

    const res = await fetch(`${baseUrl}/api/broadcast/logs?page=2&limit=5&search=Promo&targetGroup=VIP`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.deepEqual(body.pagination, { page: 2, limit: 5, total: 14, totalPages: 3 });
    assert.equal(capturedArgs.skip, 5);
    assert.equal(capturedArgs.take, 5);
    assert.equal(capturedArgs.where.targetGroup, 'VIP');
    assert.equal(capturedArgs.where.OR.length, 2);
    assert.deepEqual(body.summary, {
      totalCampaigns: 14,
      totalSent: 50,
      totalFailed: 2,
      campaignsToday: 14,
    });
  });

  it('POST /api/broadcast/send creates and sends an ad campaign to non-banned users', async () => {
    let userWhere = null;
    let savedLog = null;
    const sentMessages = [];

    prisma.user = {
      findMany: async (args) => {
        userWhere = args.where;
        return [
          { id: 1, telegramId: '111111', name: 'User A' },
          { id: 2, telegramId: '222222', name: 'User B' },
        ];
      },
    };
    prisma.broadcastLog = {
      create: async ({ data }) => {
        savedLog = data;
        return { id: 101, ...data };
      },
    };
    bot.telegram.sendMessage = async (chatId, text, extra) => {
      if (chatId === '222222') {
        throw new Error('Forbidden: bot was blocked by the user');
      }
      sentMessages.push({ chatId, text, extra });
    };

    const res = await fetch(`${baseUrl}/api/broadcast/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: 'Flash Sale 50%',
        message: 'Join **VIP** today!',
        targetGroup: 'ALL',
        buttonText: 'Join Now',
        buttonUrl: 'https://t.me/example',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.sentCount, 1);
    assert.equal(body.data.failedCount, 1);
    assert.equal(body.data.total, 2);
    assert.deepEqual(userWhere, { isBanned: false });
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].chatId, '111111');
    assert.equal(sentMessages[0].extra.reply_markup.inline_keyboard[0][0].url, 'https://t.me/example');
    assert.equal(savedLog.title, 'Flash Sale 50%');
    assert.equal(savedLog.sentCount, 1);
    assert.equal(savedLog.failedCount, 1);
  });

  it('POST /api/payment/webhook enforces PAYMENT_WEBHOOK_SECRET when configured', async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'webhook-secret-xyz';

    const noSecretRes = await fetch(`${baseUrl}/api/payment/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(noSecretRes.status, 401);

    const badSecretRes = await fetch(`${baseUrl}/api/payment/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': 'wrong',
      },
      body: JSON.stringify({}),
    });
    assert.equal(badSecretRes.status, 401);

    const validSecretRes = await fetch(`${baseUrl}/api/payment/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': 'webhook-secret-xyz',
      },
      body: JSON.stringify({}),
    });
    // Passes webhook secret check and reaches payload validation (400)
    assert.equal(validSecretRes.status, 400);
  });

  it('GET /api/users supports filter=VIP, filter=ACTIVE, and filter=BANNED', async () => {
    let lastWhere = null;
    prisma.user = {
      findMany: async (args) => {
        lastWhere = args.where;
        return [];
      },
      count: async () => 0,
    };

    await fetch(`${baseUrl}/api/users?filter=VIP`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    // VIP = ACTIVE ហើយ (LIFETIME ឬ expire_date នៅអនាគត)
    assert.equal(lastWhere.subscriptions.some.status, 'ACTIVE');
    assert.equal(lastWhere.subscriptions.some.OR[0].planType, 'LIFETIME');
    assert.ok(lastWhere.subscriptions.some.OR[1].expireDate.gt instanceof Date);

    await fetch(`${baseUrl}/api/users?filter=ACTIVE`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.ok(lastWhere.lastActive?.gte instanceof Date);

    await fetch(`${baseUrl}/api/users?filter=BANNED`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(lastWhere.isBanned, true);
  });

  it('POST /api/users and PUT /api/users/:id validate and manage users', async () => {
    // Missing fields -> 400
    const badRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'No ID' }),
    });
    assert.equal(badRes.status, 400);

    // Duplicate telegramId -> 409
    prisma.user = {
      findUnique: async () => ({ id: 1, telegramId: '999' }),
    };
    const dupRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ telegramId: '999', name: 'Dup User' }),
    });
    assert.equal(dupRes.status, 409);

    // Create user + LIFETIME subscription -> 201
    let subCreated = null;
    prisma.user = {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: 50, ...data }),
    };
    prisma.subscription = {
      create: async ({ data }) => {
        subCreated = data;
        return { id: 1, ...data };
      },
    };
    const createRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ telegramId: '777', name: 'New VIP', username: '@newvip', planType: 'LIFETIME' }),
    });
    assert.equal(createRes.status, 201);
    assert.equal(subCreated.planType, 'LIFETIME');

    // Update user -> 200
    prisma.user = {
      findUnique: async () => ({ id: 50, name: 'New VIP', username: 'newvip' }),
      update: async ({ data }) => ({ id: 50, ...data }),
    };
    prisma.subscription = {
      updateMany: async () => ({ count: 1 }),
      create: async () => ({ id: 2 }),
    };
    const updateRes = await fetch(`${baseUrl}/api/users/50`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Updated VIP', planType: 'NONE', isBanned: true }),
    });
    assert.equal(updateRes.status, 200);

    // Delete user -> 200
    prisma.user = {
      findUnique: async () => ({ id: 50 }),
      delete: async () => ({ id: 50 }),
    };
    const delUserRes = await fetch(`${baseUrl}/api/users/50`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delUserRes.status, 200);
  });

  it('GET/POST/PUT/DELETE /api/channels, check, recover, and DELETE /api/thumbnails/:id work properly', async () => {
    prisma.channel = {
      findMany: async () => [
        { id: 1, name: 'NIKA VIP', channelId: '-1001', role: 'VIP', status: 'LIVE' },
        { id: 2, name: 'NIKA Backup', channelId: '-1002', role: 'BACKUP', status: 'LIVE' },
      ],
      count: async ({ where } = {}) => {
        if (where?.status === 'LIVE') return 2;
        if (where?.status === 'BANNED') return 1;
        return 3;
      },
      findUnique: async () => null,
      create: async ({ data }) => ({ id: 4, ...data }),
    };

    bot.telegram.getChat = async (id) => ({
      id,
      linked_chat_id: id === '-1001' ? -1005859426731 : undefined,
    });

    const chRes = await fetch(`${baseUrl}/api/channels`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(chRes.status, 200);
    const chBody = await chRes.json();
    assert.equal(chBody.success, true);
    assert.equal(chBody.data.length, 2);
    assert.equal(chBody.data[0].commentsEnabled, true);
    assert.equal(chBody.data[0].linkedChatId, '-1005859426731');
    assert.equal(chBody.data[1].commentsEnabled, false);
    assert.deepEqual(chBody.summary, {
      totalChannels: 3,
      liveChannels: 2,
      bannedChannels: 1,
    });

    // POST /api/channels (create NIKA Backup)
    const createChRes = await fetch(`${baseUrl}/api/channels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'NIKA Backup 2', channelId: '-100999', role: 'BACKUP' }),
    });
    assert.equal(createChRes.status, 201);

    // POST /api/channels/:id/check (BANNED when getChat throws)
    prisma.channel = {
      findUnique: async () => ({ id: 1, channelId: '-1001', status: 'LIVE' }),
      update: async ({ data }) => ({ id: 1, channelId: '-1001', ...data }),
    };
    bot.telegram.getChat = async () => {
      throw new Error('Forbidden: bot was kicked');
    };
    const checkRes = await fetch(`${baseUrl}/api/channels/1/check`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(checkRes.status, 200);
    const checkBody = await checkRes.json();
    assert.equal(checkBody.data.status, 'BANNED');

    // POST /api/channels/recover (FREE channel failover)
    let bannedRole = null;
    prisma.channel = {
      updateMany: async ({ where }) => {
        bannedRole = where.role;
        return { count: 1 };
      },
      findUnique: async () => ({ id: 2, channelId: '-1002', role: 'BACKUP' }),
      update: async ({ data }) => ({ id: 2, ...data }),
    };
    const recRes = await fetch(`${baseUrl}/api/channels/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ targetRole: 'FREE', newChannelId: '-1002' }),
    });
    assert.equal(recRes.status, 200);
    assert.equal(bannedRole, 'FREE');

    prisma.videoThumbnail = {
      findUnique: async () => ({ id: 5, videoTitle: 'Old', videoThumbnail: 'https://example.com/old.jpg' }),
      update: async ({ data }) => ({ id: 5, ...data }),
      delete: async () => ({ id: 5 }),
    };
    const putRes = await fetch(`${baseUrl}/api/thumbnails/5`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ videoTitle: 'Updated Video' }),
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.data.videoTitle, 'Updated Video');

    const delRes = await fetch(`${baseUrl}/api/thumbnails/5`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delRes.status, 200);
  });

  it('checkAllChannelsHealth checks all channels and marks unreachable ones as BANNED', async () => {
    const updates = [];
    prisma.channel = {
      findMany: async () => [
        { id: 1, channelId: '-1001', status: 'LIVE', isActive: true },
        { id: 2, channelId: '-1002', status: 'LIVE', isActive: true },
      ],
      update: async ({ where, data }) => {
        updates.push({ id: where.id, data });
        return { id: where.id, ...data };
      },
    };

    const mockTelegram = {
      getChat: async (id) => {
        if (id === '-1002') throw new Error('Forbidden: bot was kicked');
        return { id };
      },
    };

    const summary = await checkAllChannelsHealth(mockTelegram);
    assert.deepEqual(summary, { checkedCount: 2, liveCount: 1, bannedCount: 1 });
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0], { id: 2, data: { status: 'BANNED', isActive: false } });
  });
});
