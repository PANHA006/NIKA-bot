/**
 * Zero-dependency Node.js 22 HTTP Load Test Runner
 * ប្រើសម្រាប់តេស្ត Admin API & Webhook ដោយមិនចាំបាច់ដំឡើង k6 ជាមុន។
 *
 * របៀបរត់៖
 *   node scripts/load-test/http-load.mjs
 *
 * Env options:
 *   BASE_URL=http://localhost:5000
 *   ADMIN_USERNAME=admin
 *   ADMIN_PASSWORD=...
 *   CONCURRENCY=25
 *   TOTAL_REQUESTS=250
 */
const BASE_URL = process.env.BASE_URL || 'http://localhost:5000';
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const CONCURRENCY = Math.max(1, Number(process.env.CONCURRENCY) || 25);
const TOTAL_REQUESTS = Math.max(1, Number(process.env.TOTAL_REQUESTS) || 250);

const percentile = (sorted, p) => {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
};

const login = async () => {
  if (!ADMIN_PASSWORD) return '';
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: ADMIN_USERNAME, password: ADMIN_PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`Login failed with HTTP ${res.status}`);
  }
  const setCookie = res.headers.get('set-cookie') || '';
  return setCookie.split(';')[0] || '';
};

const run = async () => {
  const cookie = await login();
  const endpoints = cookie
    ? [
        '/api/health',
        '/api/stats',
        '/api/users?page=1&limit=20',
        '/api/payment/list?page=1&limit=20',
        '/api/thumbnails?page=1&limit=20',
        '/api/channels?page=1&limit=20',
      ]
    : ['/api/health'];

  const latencies = [];
  const statusCounts = new Map();
  let nextIndex = 0;

  const startedAt = performance.now();

  const worker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= TOTAL_REQUESTS) return;
      const path = endpoints[idx % endpoints.length];
      const t0 = performance.now();
      try {
        const res = await fetch(`${BASE_URL}${path}`, {
          headers: cookie ? { Cookie: cookie } : {},
        });
        await res.arrayBuffer();
        latencies.push(performance.now() - t0);
        statusCounts.set(res.status, (statusCounts.get(res.status) || 0) + 1);
      } catch {
        latencies.push(performance.now() - t0);
        statusCounts.set('ERR', (statusCounts.get('ERR') || 0) + 1);
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const totalMs = performance.now() - startedAt;

  latencies.sort((a, b) => a - b);
  const summary = {
    baseUrl: BASE_URL,
    authenticated: Boolean(cookie),
    concurrency: CONCURRENCY,
    totalRequests: TOTAL_REQUESTS,
    durationMs: Math.round(totalMs),
    rps: Number(((TOTAL_REQUESTS / totalMs) * 1000).toFixed(1)),
    p50Ms: Number(percentile(latencies, 50).toFixed(1)),
    p95Ms: Number(percentile(latencies, 95).toFixed(1)),
    p99Ms: Number(percentile(latencies, 99).toFixed(1)),
    statuses: Object.fromEntries(statusCounts),
  };

  console.log(JSON.stringify(summary, null, 2));
  const fiveXx = Array.from(statusCounts.entries())
    .filter(([code]) => code === 'ERR' || Number(code) >= 500)
    .reduce((sum, [, count]) => sum + count, 0);
  if (fiveXx > 0) process.exitCode = 1;
};

run().catch((err) => {
  console.error('Load test error:', err.message);
  process.exit(1);
});
