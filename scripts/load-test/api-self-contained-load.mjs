/**
 * Self-contained API & Webhook Load Test (Zero external DB / Telegram dependencies)
 * Runs against an ephemeral in-process Express server with mocked Prisma.
 *
 * Usage:
 *   node scripts/load-test/api-self-contained-load.mjs
 */
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'load-test-admin-pass';
process.env.ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || 'load-test-token-secret-32chars!';
process.env.PAYMENT_WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || 'load-test-webhook-secret';
process.env.PAYMENT_WEBHOOK_HMAC_SECRET =
  process.env.PAYMENT_WEBHOOK_HMAC_SECRET || 'load-test-hmac-secret';

const { prisma } = await import('../../backend/src/database/prisma.js');
const { createApiApp } = await import('../../backend/src/api/server.js');
const { createAdminToken } = await import('../../backend/src/services/authService.js');

const percentile = (sorted, p) => {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
};

const setupMockPrisma = () => {
  prisma.$queryRaw = async () => [{ '?column?': 1 }];
  prisma.user = {
    count: async () => 1250,
    findMany: async () => [
      {
        id: 1,
        telegramId: '7218162967',
        name: 'Load Test User',
        username: 'load_user',
        isBanned: false,
        lastActive: new Date(),
        createdAt: new Date(),
        subscriptions: [{ planType: 'MONTHLY', expireDate: new Date(Date.now() + 86400_000) }],
      },
    ],
  };
  prisma.subscription = {
    count: async () => 420,
    findMany: async () => [],
  };
  prisma.payment = {
    count: async () => 500,
    findMany: async () => [],
    findUnique: async () => null,
    aggregate: async () => ({ _sum: { amount: 420 }, _count: 420 }),
  };
  prisma.videoThumbnail = {
    count: async () => 45,
    findMany: async () => [],
  };
  prisma.channel = {
    count: async () => 5,
    findMany: async () => [],
  };
};

const runLoadBurst = async ({ baseUrl, totalRequests, concurrency, makeRequest }) => {
  const latencies = [];
  const statuses = new Map();
  let nextIdx = 0;
  const startedAt = performance.now();

  const worker = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) return;
      const t0 = performance.now();
      try {
        const res = await makeRequest(idx, baseUrl);
        await res.arrayBuffer();
        latencies.push(performance.now() - t0);
        statuses.set(res.status, (statuses.get(res.status) || 0) + 1);
      } catch {
        latencies.push(performance.now() - t0);
        statuses.set('ERR', (statuses.get('ERR') || 0) + 1);
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const durationMs = performance.now() - startedAt;
  latencies.sort((a, b) => a - b);

  return {
    totalRequests,
    concurrency,
    durationMs: Math.round(durationMs),
    rps: Number(((totalRequests / durationMs) * 1000).toFixed(1)),
    p50Ms: Number(percentile(latencies, 50).toFixed(1)),
    p95Ms: Number(percentile(latencies, 95).toFixed(1)),
    p99Ms: Number(percentile(latencies, 99).toFixed(1)),
    statuses: Object.fromEntries(statuses),
  };
};

const startServer = (app) =>
  new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });

const main = async () => {
  setupMockPrisma();
  const { token } = createAdminToken(process.env.ADMIN_USERNAME);

  // 1. Throughput & Latency test (rateLimit disabled to measure pure Express/Route performance)
  const perfApp = createApiApp({ rateLimit: false, httpLogging: false });
  const { server: perfServer, baseUrl: perfUrl } = await startServer(perfApp);

  let dashboardResult;
  let webhookResult;
  try {
    const readEndpoints = [
      '/api/health',
      '/api/stats',
      '/api/users?page=1&limit=20',
      '/api/payment/list?page=1&limit=20',
      '/api/thumbnails?page=1&limit=20',
      '/api/channels?page=1&limit=20',
    ];

    dashboardResult = await runLoadBurst({
      baseUrl: perfUrl,
      totalRequests: 600,
      concurrency: 40,
      makeRequest: (idx, url) =>
        fetch(`${url}${readEndpoints[idx % readEndpoints.length]}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
    });

    webhookResult = await runLoadBurst({
      baseUrl: perfUrl,
      totalRequests: 200,
      concurrency: 25,
      makeRequest: (idx, url) => {
        const body = JSON.stringify({
          order_id: `LOAD-ORD-${idx}`,
          status: 'SUCCESS',
          amount: 1,
          transaction_ref: `TX-${idx}`,
        });
        const signature = createHmac('sha256', process.env.PAYMENT_WEBHOOK_HMAC_SECRET)
          .update(body)
          .digest('hex');
        return fetch(`${url}/api/payment/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-webhook-secret': process.env.PAYMENT_WEBHOOK_SECRET,
            'x-webhook-signature': signature,
          },
          body,
        });
      },
    });
  } finally {
    await new Promise((resolve) => perfServer.close(resolve));
  }

  // 2. Production Rate-Limiter verification (rateLimit enabled)
  const limitedApp = createApiApp({ rateLimit: true, httpLogging: false });
  const { server: limitedServer, baseUrl: limitedUrl } = await startServer(limitedApp);
  let rateLimitResult;
  try {
    rateLimitResult = await runLoadBurst({
      baseUrl: limitedUrl,
      totalRequests: 320,
      concurrency: 20,
      makeRequest: (_idx, url) =>
        fetch(`${url}/api/stats`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
    });
  } finally {
    await new Promise((resolve) => limitedServer.close(resolve));
  }

  const report = {
    dashboardReadBurst: dashboardResult,
    webhookHmacBurst: webhookResult,
    rateLimitVerification: rateLimitResult,
  };

  console.log(JSON.stringify(report, null, 2));

  // Assertions: zero 5xx or network errors
  for (const [name, result] of Object.entries(report)) {
    const badCount = Object.entries(result.statuses)
      .filter(([code]) => code === 'ERR' || Number(code) >= 500)
      .reduce((sum, [, count]) => sum + count, 0);
    assert.equal(badCount, 0, `${name} had ${badCount} 5xx/network errors`);
  }

  assert.equal(dashboardResult.statuses[200], 600, 'Expected all 600 dashboard reads to return 200');
  assert.ok(
    (rateLimitResult.statuses[429] || 0) >= 15,
    'Expected rate limiter to return HTTP 429 after 300 req/min'
  );
};

main().catch((err) => {
  console.error('Self-contained load test failed:', err);
  process.exit(1);
});
