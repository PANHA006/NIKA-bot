import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import {
  getGatewaySettingsSync,
  resetSupportSettingsCache,
} from '../src/services/supportSettingsService.js';
import { buildSupportMessage, getSupportKeyboard } from '../src/handlers/commands/support.js';

describe('Admin Settings API & Live Bot Support Sync', () => {
  let server;
  let baseUrl;
  let token;
  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalAppSetting = prisma.appSetting;

  beforeEach(async () => {
    resetSupportSettingsCache();
    process.env.ADMIN_TOKEN_SECRET = 'settings-test-secret';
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
    resetSupportSettingsCache();
    prisma.appSetting = originalAppSetting;
    if (originalSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
    else process.env.ADMIN_TOKEN_SECRET = originalSecret;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('GET and PUT /api/settings/admin persist settings and immediately update Bot support message', async () => {
    const store = new Map();
    prisma.appSetting = {
      findMany: async () => Array.from(store.entries()).map(([key, value]) => ({ key, value })),
      upsert: async ({ where, update }) => {
        store.set(where.key, update.value);
        return { key: where.key, value: update.value };
      },
    };

    const badRes = await fetch(`${baseUrl}/api/settings/admin`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ supportUsername: 'a', serviceHours: '9am-5pm' }),
    });
    assert.equal(badRes.status, 400);

    const putRes = await fetch(`${baseUrl}/api/settings/admin`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        supportUsername: '@new_admin_support',
        serviceHours: '9:00 AM - 11:00 PM',
        gatewayAccountId: 'nika_shop@bkrt',
        gatewayMerchantName: 'NIKA Official',
        gatewayStoreLabel: 'NIKA Store',
      }),
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.data.supportUsername, 'new_admin_support');
    assert.equal(putBody.data.supportUrl, 'https://t.me/new_admin_support');
    assert.equal(putBody.data.gatewayAccountId, 'nika_shop@bkrt');
    assert.equal(putBody.data.gatewayMerchantName, 'NIKA Official');
    assert.equal(getGatewaySettingsSync().accountId, 'nika_shop@bkrt');
    assert.equal(getGatewaySettingsSync().merchantName, 'NIKA Official');

    const msg = buildSupportMessage();
    assert.match(msg, /@new_admin_support/);
    assert.match(msg, /https:\/\/t\.me\/new_admin_support/);
    assert.match(msg, /9:00 AM - 11:00 PM/);

    const kb = getSupportKeyboard();
    assert.equal(kb.reply_markup.inline_keyboard[0][0].url, 'https://t.me/new_admin_support');

    const getRes = await fetch(`${baseUrl}/api/settings/admin`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.data.supportUsername, 'new_admin_support');
  });
});
