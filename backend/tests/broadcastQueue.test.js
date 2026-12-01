import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import { jobQueue } from '../src/services/jobQueue.js';

/**
 * F7 — Background job queue for broadcasts
 * ការផ្សាយទៅអ្នកទទួលច្រើនត្រូវដាក់ក្នុង Queue (202) ជំនួសការផ្ញើក្នុង HTTP Request។
 */
describe('F7 — Broadcast queue routing', () => {
  let server;
  let baseUrl;
  let token;

  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalThreshold = process.env.BROADCAST_SYNC_THRESHOLD;
  const originalPayment = prisma.payment;
  const originalUser = prisma.user;
  const originalBroadcastLog = prisma.broadcastLog;
  const originalSendMessage = bot.telegram.sendMessage;

  const originalIsReady = jobQueue.isReady;
  const originalEnqueueBroadcast = jobQueue.enqueueBroadcast;

  const makeUsers = (count) =>
    Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      telegramId: `90000${i}`,
      name: `User ${i}`,
    }));

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'broadcast-queue-test-secret';
    process.env.BROADCAST_SYNC_THRESHOLD = '5';
    token = createAdminToken('admin').token;

    const app = createApiApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    jobQueue.isReady = originalIsReady;
    jobQueue.enqueueBroadcast = originalEnqueueBroadcast;

    prisma.payment = originalPayment;
    prisma.user = originalUser;
    prisma.broadcastLog = originalBroadcastLog;
    bot.telegram.sendMessage = originalSendMessage;

    if (originalSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
    else process.env.ADMIN_TOKEN_SECRET = originalSecret;

    if (originalThreshold === undefined) delete process.env.BROADCAST_SYNC_THRESHOLD;
    else process.env.BROADCAST_SYNC_THRESHOLD = originalThreshold;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  const sendAd = (body = {}) =>
    fetch(`${baseUrl}/api/broadcast/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: 'Promo', message: 'Hello **VIP**', targetGroup: 'ALL', ...body }),
    });

  it('queues the campaign and returns 202 when the audience exceeds the threshold', async () => {
    prisma.user = { findMany: async () => makeUsers(50) };
    prisma.broadcastLog = {
      create: async ({ data }) => ({ id: 77, ...data }),
    };

    let enqueued = null;
    jobQueue.isReady = () => true;
    jobQueue.enqueueBroadcast = async (payload) => {
      enqueued = payload;
      return 'job-abc';
    };

    const res = await sendAd();
    assert.equal(res.status, 202);

    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.queued, true);
    assert.equal(body.jobId, 'job-abc');
    assert.equal(body.logId, 77);
    assert.equal(body.data.total, 50);
    assert.equal(body.data.status, 'RUNNING');

    assert.equal(enqueued.logId, 77);
    assert.equal(enqueued.message, 'Hello **VIP**');
    assert.equal(enqueued.targetGroup, 'ALL');
  });

  it('sends synchronously when the audience is below the threshold', async () => {
    prisma.user = { findMany: async () => makeUsers(2) };
    let createdLog = null;
    prisma.broadcastLog = {
      create: async ({ data }) => {
        createdLog = data;
        return { id: 78, ...data };
      },
    };

    let enqueueCalled = false;
    jobQueue.isReady = () => true;
    jobQueue.enqueueBroadcast = async () => {
      enqueueCalled = true;
      return 'should-not-happen';
    };

    const sent = [];
    bot.telegram.sendMessage = async (chatId, text) => {
      sent.push(chatId);
      return { message_id: 1 };
    };

    const res = await sendAd();
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.queued, false);
    assert.equal(body.data.total, 2);
    assert.equal(body.data.sentCount, 2);
    assert.equal(enqueueCalled, false);
    assert.equal(sent.length, 2);
    assert.equal(createdLog.status, 'DONE');
    assert.equal(createdLog.total, 2);
  });

  it('falls back to synchronous sending when the queue is not ready', async () => {
    prisma.user = { findMany: async () => makeUsers(50) };
    prisma.broadcastLog = {
      create: async ({ data }) => ({ id: 79, ...data }),
    };

    jobQueue.isReady = () => false;
    bot.telegram.sendMessage = async () => ({ message_id: 1 });

    const res = await sendAd();
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.queued, false);
    assert.equal(body.data.total, 50);
  });

  it('falls back to synchronous sending when enqueue fails and removes the orphan log', async () => {
    prisma.user = { findMany: async () => makeUsers(50) };
    let deletedId = null;
    prisma.broadcastLog = {
      create: async ({ data }) => ({ id: 80, ...data }),
      delete: async ({ where }) => {
        deletedId = where.id;
        return { id: where.id };
      },
    };

    jobQueue.isReady = () => true;
    jobQueue.enqueueBroadcast = async () => null;
    bot.telegram.sendMessage = async () => ({ message_id: 1 });

    const res = await sendAd();
    assert.equal(res.status, 200);
    assert.equal(deletedId, 80);
  });

  it('GET /api/broadcast/jobs/:id reports progress and 404s for unknown ids', async () => {
    prisma.broadcastLog = {
      findUnique: async ({ where }) => {
        if (where.id !== 77) return null;
        return {
          id: 77,
          title: 'Promo',
          status: 'RUNNING',
          total: 50,
          sentCount: 20,
          failedCount: 1,
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
        };
      },
    };

    const ok = await fetch(`${baseUrl}/api/broadcast/jobs/77`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.data.status, 'RUNNING');
    assert.equal(body.data.total, 50);
    assert.equal(body.data.sentCount, 20);
    assert.equal(body.data.failedCount, 1);

    const missing = await fetch(`${baseUrl}/api/broadcast/jobs/999`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(missing.status, 404);
  });
});
