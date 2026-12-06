# Load Test Suite — Telegram Bot NIKA (1,000+ Users)

> ⚠️ **សំខាន់**: រត់លើបរិស្ថាន **Local / Staging** តែប៉ុណ្ណោះ — ហាមរត់លើ Production DB ឬ Telegram Token ពិត។

## ១. Self-Contained API + Webhook + Rate-Limit Load Test (មិនបាច់បើក DB/Server មុន)

```bash
node scripts/load-test/api-self-contained-load.mjs
```

## ២. HTTP API Load Test (Node.js — តេស្តលើ Server កំពុងរត់)

```bash
# Health check load (25 concurrent, 250 requests)
node scripts/load-test/http-load.mjs

# Admin Dashboard endpoints (ជាមួយ Login)
ADMIN_USERNAME=admin ADMIN_PASSWORD=your_pass CONCURRENCY=30 TOTAL_REQUESTS=300 node scripts/load-test/http-load.mjs
```

## ២. HTTP API + Webhook Burst (ជាមួយ k6)

```bash
k6 run \
  -e BASE_URL=http://localhost:5000 \
  -e ADMIN_USERNAME=admin \
  -e ADMIN_PASSWORD=your_pass \
  -e WEBHOOK_SECRET=your_webhook_secret \
  scripts/load-test/k6-api-load.js
```

## ៣. Bot 1,000-User Burst Simulation (Mocked Telegram)

វាស់ throughput នៃ `bannedUserMiddleware` TTL cache (30s) និង concurrency 3,000 updates (1,000 users × 3 actions)៖

```bash
node scripts/load-test/bot-1000-users.mjs
```
