import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiApp } from '../src/api/server.js';
import { bot } from '../src/config/bot.js';
import { prisma } from '../src/database/prisma.js';

const startServer = async () => {
  const app = createApiApp({ rateLimit: false, httpLogging: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
};

describe('Vercel Serverless Endpoints (/api/telegram/webhook & /api/cron/tick)', () => {
  const originalHandleUpdate = bot.handleUpdate;
  const originalAppSetting = prisma.appSetting;
  const originalChannel = prisma.channel;
  const originalPayment = prisma.payment;
  const originalSubscription = prisma.subscription;
  const originalEnv = {
    TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
    CRON_SECRET: process.env.CRON_SECRET,
  };

  beforeEach(() => {
    prisma.appSetting = { findMany: async () => [] };
    prisma.channel = { findMany: async () => [] };
    prisma.payment = {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
      deleteMany: async () => ({ count: 0 }),
    };
    prisma.subscription = {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    };
  });

  afterEach(() => {
    bot.handleUpdate = originalHandleUpdate;
    prisma.appSetting = originalAppSetting;
    prisma.channel = originalChannel;
    prisma.payment = originalPayment;
    prisma.subscription = originalSubscription;

    for (const [k, v] of Object.entries(originalEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('enforces TELEGRAM_WEBHOOK_SECRET and dispatches valid update to bot.handleUpdate', async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    const { server, baseUrl } = await startServer();

    try {
      const noSecretRes = await fetch(`${baseUrl}/api/telegram/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ update_id: 1 }),
      });
      assert.equal(noSecretRes.status, 503);

      process.env.TELEGRAM_WEBHOOK_SECRET = 'tg-secret-xyz';

      const badRes = await fetch(`${baseUrl}/api/telegram/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-bot-api-secret-token': 'wrong',
        },
        body: JSON.stringify({ update_id: 1 }),
      });
      assert.equal(badRes.status, 401);

      let handledUpdate = null;
      bot.handleUpdate = async (update) => {
        handledUpdate = update;
      };

      const okRes = await fetch(`${baseUrl}/api/telegram/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-bot-api-secret-token': 'tg-secret-xyz',
        },
        body: JSON.stringify({ update_id: 42, message: { text: '/start' } }),
      });
      const okBody = await okRes.json();

      assert.equal(okRes.status, 200);
      assert.equal(okBody.ok, true);
      assert.equal(handledUpdate.update_id, 42);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it('enforces CRON_SECRET on GET /api/cron/tick and executes maintenance tasks', async () => {
    delete process.env.CRON_SECRET;
    const { server, baseUrl } = await startServer();

    try {
      const noSecretRes = await fetch(`${baseUrl}/api/cron/tick`);
      assert.equal(noSecretRes.status, 503);

      process.env.CRON_SECRET = 'cron-secret-123';

      const badRes = await fetch(`${baseUrl}/api/cron/tick`, {
        headers: { Authorization: 'Bearer wrong' },
      });
      assert.equal(badRes.status, 401);

      const okRes = await fetch(`${baseUrl}/api/cron/tick`, {
        headers: { Authorization: 'Bearer cron-secret-123' },
      });
      const okBody = await okRes.json();

      assert.equal(okRes.status, 200);
      assert.equal(okBody.ok, true);
      assert.ok(okBody.results);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
