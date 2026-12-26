import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';
import {
  clearLogEntries,
  pruneExpiredLogs,
  pushLogEntry,
  queryLogEntries,
} from '../src/services/logBufferService.js';

describe('Logs Management API & Buffer Service', () => {
  let server;
  let baseUrl;
  let token;
  let prevSecret;

  before(async () => {
    prevSecret = process.env.ADMIN_TOKEN_SECRET;
    process.env.ADMIN_TOKEN_SECRET = 'test-logs-secret';
    token = createAdminToken('admin').token;

    const app = createApiApp({ rateLimit: false, httpLogging: false });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (prevSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
    else process.env.ADMIN_TOKEN_SECRET = prevSecret;
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    clearLogEntries();
  });

  it('classifies USER, ADMIN, TOOL, ERROR logs and redacts sensitive fields', () => {
    const userEntry = pushLogEntry({
      level: 'info',
      message: 'User 7218162967 (@nika_admin_baby) "/start" (120ms)',
      meta: { token: 'secret-bot-token' },
    });
    const adminEntry = pushLogEntry({
      level: 'info',
      message: 'Admin POST /api/users -> 201 (45ms)',
      meta: { adminUsername: 'admin', password: '123' },
    });
    const toolErr = pushLogEntry({
      level: 'error',
      message: 'Gateway timeout',
      meta: { orderId: 'INV-1' },
    });

    assert.equal(userEntry.category, 'USER');
    assert.equal(userEntry.meta.token, '[redacted]');
    assert.equal(adminEntry.category, 'ADMIN');
    assert.equal(adminEntry.meta.password, '[redacted]');
    assert.equal(toolErr.category, 'TOOL');
    assert.equal(toolErr.isError, true);

    const { counts } = queryLogEntries({ category: 'ALL' });
    assert.equal(counts.all, 3);
    assert.equal(counts.user, 1);
    assert.equal(counts.admin, 1);
    assert.equal(counts.tool, 1);
    assert.equal(counts.error, 1);
  });

  it('rejects unauthenticated GET /api/logs with 401', async () => {
    const res = await fetch(`${baseUrl}/api/logs`);
    assert.equal(res.status, 401);
  });

  it('filters logs via GET /api/logs and clears via DELETE /api/logs', async () => {
    pushLogEntry({ level: 'info', message: 'User 101 (@dara) "💳 Buy VIP" (80ms)' });
    pushLogEntry({ level: 'warn', message: 'Could not reach gateway', meta: { orderId: 'INV-99' } });

    const resUser = await fetch(`${baseUrl}/api/logs?category=USER`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(resUser.status, 200);
    const bodyUser = await resUser.json();
    assert.equal(bodyUser.data.length, 1);
    assert.equal(bodyUser.data[0].category, 'USER');

    const resErr = await fetch(`${baseUrl}/api/logs?category=ERROR&search=INV-99`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(resErr.status, 200);
    const bodyErr = await resErr.json();
    assert.equal(bodyErr.data.length, 1);
    assert.equal(bodyErr.data[0].level, 'warn');

    const resDel = await fetch(`${baseUrl}/api/logs`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(resDel.status, 200);
    const bodyDel = await resDel.json();
    assert.equal(bodyDel.success, true);
    assert.ok(bodyDel.cleared >= 2);
  });

  it('prunes logs older than LOG_BUFFER_TTL_HOURS automatically', () => {
    const prevTtl = process.env.LOG_BUFFER_TTL_HOURS;
    try {
      const now = Date.now();
      const oldTs = new Date(now - 25 * 3600 * 1000).toISOString();
      const freshTs = new Date(now - 1 * 3600 * 1000).toISOString();

      process.env.LOG_BUFFER_TTL_HOURS = '0';
      pushLogEntry({ level: 'info', message: 'Old log entry', timestamp: oldTs });
      pushLogEntry({ level: 'info', message: 'Fresh log entry', timestamp: freshTs });

      process.env.LOG_BUFFER_TTL_HOURS = '24';
      const pruned = pruneExpiredLogs(now);
      assert.equal(pruned, 1);

      const { items } = queryLogEntries({ category: 'ALL' });
      assert.equal(items.length, 1);
      assert.equal(items[0].message, 'Fresh log entry');
    } finally {
      if (prevTtl === undefined) delete process.env.LOG_BUFFER_TTL_HOURS;
      else process.env.LOG_BUFFER_TTL_HOURS = prevTtl;
    }
  });
});
