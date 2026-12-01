import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import { prisma } from '../src/database/prisma.js';

/**
 * F25 — Deprecated /api/payment/channel/migrate keeps working but advertises
 * its replacement and delegates to the same recovery logic as
 * /api/channels/recover.
 */
describe('F25 — Deprecated channel migrate endpoint', () => {
  let server;
  let baseUrl;
  let token;

  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalChannel = prisma.channel;

  beforeEach(async () => {
    process.env.ADMIN_TOKEN_SECRET = 'deprecation-test-secret';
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
    prisma.channel = originalChannel;

    if (originalSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
    else process.env.ADMIN_TOKEN_SECRET = originalSecret;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('returns Deprecation headers and a successor link (SERVICE role)', async () => {
    prisma.channel = {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => ({ id: 9, channelId: '-100999' }),
      update: async ({ data }) => ({ id: 9, channelId: '-100999', ...data }),
      create: async ({ data }) => ({ id: 10, ...data }),
    };

    const res = await fetch(`${baseUrl}/api/payment/channel/migrate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ new_channel_id: '-100999', targetRole: 'SERVICE' }),
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('deprecation'), 'true');
    assert.match(res.headers.get('link') || '', /\/api\/channels\/recover/);
    assert.ok(res.headers.get('sunset'));

    const body = await res.json();
    assert.equal(body.deprecated, true);
    assert.equal(body.data.newChannelId, '-100999');
    assert.match(body.message, /\/api\/channels\/recover/);
  });

  it('still validates the payload', async () => {
    const res = await fetch(`${baseUrl}/api/payment/channel/migrate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    });

    assert.equal(res.status, 400);
  });

  it('requires admin authentication', async () => {
    const res = await fetch(`${baseUrl}/api/payment/channel/migrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_channel_id: '-100999' }),
    });

    assert.equal(res.status, 401);
  });
});
