import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { prisma } from '../src/database/prisma.js';
import { createUsersRouter } from '../src/api/routes/users.js';

const startTempServer = async (router) => {
  const app = express();
  app.use(express.json());
  app.use('/api/users', router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
};

describe('POST /api/users/:id/invite — Admin One-Time VIP Invite', () => {
  const originalUser = prisma.user;

  beforeEach(() => {
    prisma.user = {
      findUnique: async () => null,
    };
  });

  afterEach(() => {
    prisma.user = originalUser;
  });

  it('returns 404 when user does not exist', async () => {
    const router = createUsersRouter();
    const { server, baseUrl } = await startTempServer(router);
    try {
      const res = await fetch(`${baseUrl}/api/users/999/invite`, { method: 'POST' });
      assert.equal(res.status, 404);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it('returns 400 when user does not have an active VIP subscription', async () => {
    prisma.user.findUnique = async () => ({ id: 5, telegramId: '55555', isBanned: false });
    const router = createUsersRouter({
      checkSubscription: async () => ({ hasAccess: false }),
    });
    const { server, baseUrl } = await startTempServer(router);
    try {
      const res = await fetch(`${baseUrl}/api/users/5/invite`, { method: 'POST' });
      const body = await res.json();
      assert.equal(res.status, 400);
      assert.match(body.error, /VIP/);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it('unbans user, creates single-use invite link, and sends plain-text DM', async () => {
    prisma.user.findUnique = async () => ({ id: 6, telegramId: '66666', isBanned: false });

    const unbannedChats = [];
    const sentMessages = [];
    const router = createUsersRouter({
      checkSubscription: async () => ({ hasAccess: true, planType: 'MONTHLY' }),
      getVipChatIds: async () => ['-100111', '-100222'],
      generateInvite: async () => ({
        success: true,
        inviteLink: 'https://t.me/+OneTimeTestLink',
      }),
      telegram: {
        unbanChatMember: async (chatId, uid, opts) => {
          unbannedChats.push({ chatId, uid, opts });
        },
        sendMessage: async (uid, text, extra) => {
          sentMessages.push({ uid, text, extra });
        },
      },
    });
    const { server, baseUrl } = await startTempServer(router);

    try {
      const res = await fetch(`${baseUrl}/api/users/6/invite`, { method: 'POST' });
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.inviteLink, 'https://t.me/+OneTimeTestLink');
      assert.equal(body.data.dmSent, true);
      assert.equal(body.data.memberLimit, 1);
      assert.equal(unbannedChats.length, 2);
      assert.equal(sentMessages.length, 1);
      assert.equal(sentMessages[0].uid, '66666');
      assert.ok(!sentMessages[0].text.includes('<b>'), 'Message must be plain text without HTML tags');
      assert.match(sentMessages[0].text, /ប្រើបានតែ ១ ដង/);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
