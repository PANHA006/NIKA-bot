import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiApp, resolveCorsOrigin, buildHealthPayload } from '../src/api/server.js';
import { prisma } from '../src/database/prisma.js';
import { bot } from '../src/config/bot.js';

/**
 * F21 / F22 — Hardened HTTP layer
 * helmet headers, strict CORS in production, JSON 404s, hidden stack traces,
 * and a health endpoint that reports dependency status.
 */
describe('F21/F22 — HTTP hardening', () => {
  let server;
  let baseUrl;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalCors = process.env.CORS_ORIGIN;
  const originalQueryRaw = prisma.$queryRaw;

  const start = async () => {
    const app = createApiApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  };

  afterEach(async () => {
    prisma.$queryRaw = originalQueryRaw;

    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;

    if (originalCors === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = originalCors;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('sets helmet security headers and hides x-powered-by', async () => {
    await start();
    const res = await fetch(`${baseUrl}/api/health`);

    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(res.headers.get('x-request-id'), 'request id should be echoed back');
  });

  it('echoes a caller supplied x-request-id', async () => {
    await start();
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { 'x-request-id': 'trace-abc-123' },
    });
    assert.equal(res.headers.get('x-request-id'), 'trace-abc-123');
  });

  it('returns JSON 404 for unknown API routes', async () => {
    await start();
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(res.status, 404);

    const body = await res.json();
    assert.equal(body.success, false);
  });

  it('allow-lists configured origins and rejects everything in production when unset', () => {
    process.env.CORS_ORIGIN = 'https://admin.example.com, https://ops.example.com';
    assert.deepEqual(resolveCorsOrigin(), ['https://admin.example.com', 'https://ops.example.com']);

    delete process.env.CORS_ORIGIN;
    process.env.NODE_ENV = 'production';
    assert.equal(resolveCorsOrigin(), false, 'production must not fall back to wildcard CORS');

    process.env.NODE_ENV = 'development';
    assert.equal(resolveCorsOrigin(), true, 'dev keeps the permissive default');
  });

  it('health reports database and job queue status', async () => {
    prisma.$queryRaw = async () => [{ '?column?': 1 }];
    await start();

    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.checks.database, 'ok');
    assert.ok('bot' in body.checks);
    assert.ok('jobQueue' in body.checks);
    assert.ok(body.uptimeSeconds >= 0);
  });

  it('health degrades with 503 when the database is unreachable', async () => {
    prisma.$queryRaw = async () => {
      throw new Error('connection terminated');
    };

    const payload = await buildHealthPayload();
    assert.equal(payload.status, 'degraded');
    assert.match(payload.checks.database, /error: connection terminated/);
  });

  it('reports the bot as ready once Telegraf has botInfo', async () => {
    const originalBotInfo = bot.botInfo;
    bot.botInfo = { username: 'nika_test_bot' };
    prisma.$queryRaw = async () => [{ '?column?': 1 }];

    try {
      const payload = await buildHealthPayload();
      assert.equal(payload.checks.bot, 'ok: @nika_test_bot');
    } finally {
      bot.botInfo = originalBotInfo;
    }
  });
});
