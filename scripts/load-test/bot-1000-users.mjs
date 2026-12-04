/**
 * Bot 1,000-User Burst Load Simulator (Mocked Telegram & DB)
 * វាស់ល្បឿន middleware (`bannedUserMiddleware` TTL cache) និង handler throughput សម្រាប់ 1,000 users
 * ដោយមិនប៉ះ Telegram API ពិត។
 *
 * របៀបរត់៖
 *   node scripts/load-test/bot-1000-users.mjs
 */
import { performance } from 'node:perf_hooks';
import {
  clearBannedUserCache,
  createBannedUserMiddleware,
} from '../../backend/src/middlewares/bannedUser.js';

const TOTAL_USERS = Number(process.env.SIM_USERS) || 1000;
const ACTIONS_PER_USER = Number(process.env.SIM_ACTIONS) || 3;
const CONCURRENCY = Number(process.env.SIM_CONCURRENCY) || 50;

const percentile = (sorted, p) => {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
};

const run = async () => {
  clearBannedUserCache();
  let dbLookups = 0;

  // Mock DB with realistic ~1ms query latency and 5% banned users
  const mockDb = {
    user: {
      findUnique: async ({ where }) => {
        dbLookups += 1;
        await new Promise((r) => setTimeout(r, 1));
        const idNum = Number(where.telegramId);
        return { isBanned: idNum % 20 === 0 };
      },
    },
  };

  const bannedMw = createBannedUserMiddleware({ db: mockDb, ttlMs: 30_000 });

  const tasks = [];
  for (let round = 0; round < ACTIONS_PER_USER; round++) {
    for (let u = 1; u <= TOTAL_USERS; u++) {
      tasks.push({ userId: 100000 + u, round });
    }
  }

  const latencies = [];
  let allowedCount = 0;
  let blockedCount = 0;
  let nextIdx = 0;

  const memBefore = process.memoryUsage().heapUsed;
  const tStart = performance.now();

  const worker = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= tasks.length) return;
      const { userId } = tasks[idx];
      const t0 = performance.now();

      let passed = false;
      await bannedMw(
        {
          chat: { type: 'private' },
          from: { id: userId },
          reply: async () => {
            blockedCount += 1;
          },
        },
        async () => {
          passed = true;
          allowedCount += 1;
        }
      );
      if (!passed && userId % 20 !== 0) {
        throw new Error(`Unexpected block for user ${userId}`);
      }
      latencies.push(performance.now() - t0);
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const totalMs = performance.now() - tStart;
  const memAfter = process.memoryUsage().heapUsed;

  latencies.sort((a, b) => a - b);
  const totalUpdates = tasks.length;
  const cacheHitRatio = Number((1 - dbLookups / totalUpdates).toFixed(3));

  console.log(
    JSON.stringify(
      {
        simulatedUsers: TOTAL_USERS,
        actionsPerUser: ACTIONS_PER_USER,
        totalUpdates,
        concurrency: CONCURRENCY,
        durationMs: Math.round(totalMs),
        updatesPerSec: Number(((totalUpdates / totalMs) * 1000).toFixed(1)),
        p50Ms: Number(percentile(latencies, 50).toFixed(2)),
        p95Ms: Number(percentile(latencies, 95).toFixed(2)),
        p99Ms: Number(percentile(latencies, 99).toFixed(2)),
        dbLookups,
        cacheHitRatio,
        allowedCount,
        blockedCount,
        heapDeltaMB: Number(((memAfter - memBefore) / (1024 * 1024)).toFixed(2)),
      },
      null,
      2
    )
  );
};

run().catch((err) => {
  console.error('Bot load simulation failed:', err);
  process.exit(1);
});
