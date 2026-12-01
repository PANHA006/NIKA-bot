import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import {
  clearChannelCaches,
  isChatLookupFailing,
  markChatLookupFailure,
} from '../src/services/channelService.js';

/**
 * F15 — Channel list pagination + negative caching of failed getChat calls
 */
describe('F15 — Channel pagination and negative cache', () => {
  let server;
  let baseUrl;
  let token;

  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalChannel = prisma.channel;
  const originalGetChat = bot.telegram.getChat;

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'channel-test-secret';
    token = createAdminToken('admin').token;
    clearChannelCaches();

    const app = createApiApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    prisma.channel = originalChannel;
    bot.telegram.getChat = originalGetChat;
    clearChannelCaches();

    if (originalSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
    else process.env.ADMIN_TOKEN_SECRET = originalSecret;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  const listChannels = (query = '') =>
    fetch(`${baseUrl}/api/channels${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

  it('returns pagination metadata and only a page of channels', async () => {
    let findManyArgs = null;
    prisma.channel = {
      findMany: async (args) => {
        findManyArgs = args;
        return [
          { id: 1, channelId: '-1001', name: 'VIP', role: 'VIP', status: 'LIVE', isActive: true },
          { id: 2, channelId: '-1002', name: 'Free', role: 'FREE', status: 'LIVE', isActive: true },
        ];
      },
      count: async (args) => (args?.where ? 2 : 25),
    };
    bot.telegram.getChat = async () => ({ linked_chat_id: null });

    const res = await listChannels('?page=2&limit=2');
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.length, 2);
    assert.equal(body.pagination.page, 2);
    assert.equal(body.pagination.limit, 2);
    assert.equal(body.pagination.total, 2);
    assert.equal(body.summary.totalChannels, 25);
    assert.equal(findManyArgs.skip, 2);
    assert.equal(findManyArgs.take, 2);
  });

  it('caches a failed getChat for 5 minutes and skips further Telegram calls', async () => {
    prisma.channel = {
      findMany: async () => [
        { id: 5, channelId: '-100555', name: 'Banned', role: 'VIP', status: 'LIVE', isActive: true },
      ],
      count: async () => 1,
    };

    let calls = 0;
    bot.telegram.getChat = async () => {
      calls += 1;
      throw new Error('403: bot was kicked from the channel chat');
    };

    await listChannels();
    assert.equal(calls, 1);
    assert.equal(isChatLookupFailing('-100555'), true);

    // Polling again should not hit Telegram
    await listChannels();
    await listChannels();
    assert.equal(calls, 1);
  });

  it('retries Telegram once the negative cache entry expires', async () => {
    prisma.channel = {
      findMany: async () => [
        { id: 6, channelId: '-100666', name: 'Temp', role: 'VIP', status: 'LIVE', isActive: true },
      ],
      count: async () => 1,
    };

    let calls = 0;
    bot.telegram.getChat = async () => {
      calls += 1;
      return { linked_chat_id: null };
    };

    // Simulate an entry that already expired
    markChatLookupFailure('-100666', Date.now() - 6 * 60 * 1000);
    assert.equal(isChatLookupFailing('-100666'), false);

    await listChannels();
    assert.equal(calls, 1);
  });
});
