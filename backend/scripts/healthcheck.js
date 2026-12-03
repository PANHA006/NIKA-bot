#!/usr/bin/env node
/**
 * Docker healthcheck៖ ហៅ /api/health ក្នុង container ខ្លួនឯង។
 * ចេញ 0 = healthy, 1 = unhealthy (DB ខូច ឬ API មិនឆ្លើយ)។
 */
const port = process.env.PORT || 5000;
const url = `http://127.0.0.1:${port}/api/health`;

const timer = setTimeout(() => {
  console.error('❌ healthcheck timeout');
  process.exit(1);
}, 4000);

try {
  const res = await fetch(url);
  clearTimeout(timer);
  if (!res.ok) {
    console.error(`❌ healthcheck failed: HTTP ${res.status}`);
    process.exit(1);
  }
  process.exit(0);
} catch (error) {
  clearTimeout(timer);
  console.error('❌ healthcheck error:', error.message);
  process.exit(1);
}
