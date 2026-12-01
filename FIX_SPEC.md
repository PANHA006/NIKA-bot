# 🔧 FIX SPEC — ផែនការកែបញ្ហា (Remediation Specification)

> **ឯកសារនេះជាការបញ្ជាក់អំពី "អ្វីនឹងត្រូវផ្លាស់ប្ដូរ" មុនពេលចាប់ផ្ដើមកូដ។**
> យោងលើ `SPEC.md` §៩ (Findings F1–F26) · កាលបរិច្ឆេទ ០១ ធ្នូ ២០២៦
> **ស្ថានភាព៖ P0 + P1 + P2 ទាំងអស់ (F1–F26) ត្រូវបានកែរួចរាល់ — មើល §៧ (Fix Log)។ រង់ចាំការត្រួតពិនិត្យ និង merge។**

---

## ០. ច្រកអនុម័ត (Approval Gate)

ការកែទាំងអស់នឹងធ្វើតាមលំដាប់ខាងក្រោម។ អ្នកអាចជ្រើសរើស **វិសាលភាព** មុនពេលខ្ញុំចាប់ផ្ដើម៖

| ជម្រើស | រួមមាន | លទ្ធផល |
|---|---|---|
| **A. P0 តែប៉ុណ្ណោះ** | F1, F2, F3 (+ tests) | ប្រព័ន្ធមានសុវត្ថិភាពគ្រប់គ្រាន់សម្រាប់ដាក់ដំណើរការ |
| **B. P0 + P1** | A + F4, F5, F6, F8, F10, F11 (+ F7 បើជ្រើស queue) | ទិន្នន័យត្រឹមត្រូវ + scale បានមធ្យម |
| **C. ទាំងអស់ (P0+P1+P2)** | B + F13–F26 | ប្រព័ន្ធ production-grade ពេញលេញ |

**គោលការណ៍៖** គ្មានការផ្លាស់ប្ដូរ schema ឬ API contract ណាមួយនឹងធ្វើឡើងដោយគ្មានការបញ្ជាក់ — ផ្នែកទី ៤ រាយបញ្ជី **breaking changes** ទាំងអស់។

---

## ១. លំដាប់ការងារ (Sequencing)

ការកែមានភាពអាស្រ័យគ្នា។ លំដាប់ដែលត្រូវធ្វើ៖

```
Phase 0 (Foundation)      F10 Decimal ──► F5 expiry ──► F8 env docs
                                │
Phase 1 (Security)        F1 webhook ──► F2 idempotency ──► F3 fallback QR ──► F11 rate limit
                                │
Phase 2 (Correctness)     F4 proxy ──► F6 cleanup route ──► F15 channels ──► F13/F14/F24/F25 cleanup
                                │
Phase 3 (Scale)           F7 job queue ──► F17 storage (optional)
                                │
Phase 4 (Operations)      F16 migrations ──► F12 helmet/logging ──► F19 reminder ──► F26 integration tests
```

**ហេតុអ្វី F10 មុនគេ?** ការប្ដូរ `Float → Decimal` ប៉ះ `paymentService.js` ដែល F1/F2/F3 ក៏កែដែរ។ ធ្វើម្តង ជៀសវាងកែឯកសារដូចគ្នាពីរដង។

---

## ២. ការបញ្ជាក់លម្អិតតាមបញ្ហា

### 🔴 F1 — សុវត្ថិភាព Webhook

**បញ្ហា:** `PAYMENT_WEBHOOK_SECRET` ទទេ → ការត្រួតពិនិត្យត្រូវរំលងទាំងស្រុង។ អ្នកណាក៏អាចបង្កើត VIP ដោយឥតបង់ប្រាក់។

**ឯកសារ:** `backend/src/api/routes/payment.js:22-71`

**ការផ្លាស់ប្ដូរ:**

1. **បិទ route បើគ្មាន secret** (fail-closed ជំនួស fail-open):

```js
router.post('/webhook', async (req, res) => {
  const expectedSecret = process.env.PAYMENT_WEBHOOK_SECRET || '';
  if (!expectedSecret) {
    console.error('❌ PAYMENT_WEBHOOK_SECRET មិនបានកំណត់ — បដិសេធ webhook');
    return res.status(503).json({ success: false, error: 'Webhook disabled: secret not configured' });
  }
  const providedSecret = String(req.headers['x-webhook-secret'] || '');
  if (!timingSafeEqualStr(providedSecret, expectedSecret)) {
    return res.status(401).json({ success: false, error: 'Invalid webhook secret' });
  }
  // ...បន្ត
});
```

2. **ផ្ទៀងផ្ទាត់ចំនួនទឹកប្រាក់** មុន activate:

```js
const payment = await prisma.payment.findUnique({ where: { orderId } });
if (!payment) return res.status(404).json({ success: false, error: 'Unknown order_id' });
if (payload.amount !== undefined && Number(payload.amount) !== Number(payment.amount)) {
  console.warn(`⚠️ Amount mismatch ${orderId}: gateway=${payload.amount} db=${payment.amount}`);
  return res.status(400).json({ success: false, error: 'Amount mismatch' });
}
```

3. **HMAC signature (ជម្រើសបន្ថែម)** — `x-webhook-signature` = `HMAC-SHA256(rawBody, secret)`។ ត្រូវការ raw body ដោយ `express.json({ verify: (req, res, buf) => { req.rawBody = buf; } })` ក្នុង `server.js`។

**Tests ថ្មី:** គ្មាន secret → 503 · secret ខុស → 401 · secret ត្រូវ → 200 · amount ខុស → 400 · order_id មិនស្គាល់ → 404។

**Acceptance:** `curl -X POST /api/payment/webhook -d '{"order_id":"INV-X","status":"PAID"}'` (គ្មាន header) → **401/503** មិនមែន 200។

---

### 🔴 F2 — Idempotency នៃការ Activate

**បញ្ហា:** `activateSubscription()` មិនពិនិត្យ status ចាស់ → ការហៅស្ទួនបន្ថែម +30 ថ្ងៃរាល់ដង។

**ឯកសារ:** `backend/src/services/paymentService.js:172-248`

**ការផ្លាស់ប្ដូរ — Atomic Claim:**

```js
export const activateSubscription = async (orderId, transactionRef = null) => {
  const now = new Date();
  const payment = await prisma.payment.findUnique({ where: { orderId }, include: { user: true } });
  if (!payment) throw new Error(`រកមិនឃើញ Payment ID: ${orderId}`);

  // 🔒 Claim បានតែម្នាក់គត់ — បើ status មិន PENDING ទេ count = 0
  const claimed = await prisma.payment.updateMany({
    where: { id: payment.id, status: 'PENDING' },
    data: {
      status: 'SUCCESS',
      paidAt: now,
      transactionRef: transactionRef || payment.transactionRef || `TXN-${Date.now()}`,
    },
  });

  if (claimed.count === 0) {
    if (payment.status === 'SUCCESS') {
      const existingSub = await prisma.subscription.findFirst({
        where: { userId: payment.userId, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
      });
      return { success: true, alreadyProcessed: true, payment, subscription: existingSub };
    }
    throw new Error(`Payment ${orderId} មិនអាច Activate បានទេ (status: ${payment.status})`);
  }

  // ...បន្តបង្កើត/បន្ថែម Subscription ដូចដើម
};
```

**ឥរិយាបថរបស់ Caller:**

| Caller | បើ `alreadyProcessed = true` |
|---|---|
| Webhook | តប 200 ដោយមិនផ្ញើសារទ្វេ |
| Bot `verify_pay` | ផ្ញើ Invite Link ថ្មី (user ស្នើដោយខ្លួនឯង) ប៉ុន្តែ **មិន** បន្ថែមថ្ងៃ |
| Admin `/api/payment/check` | តបធម្មតា មិនផ្ញើសារ |

**Tests ថ្មី:** ហៅ `activateSubscription(orderId)` ៥ ដង → `expire_date` បូក **៣០ ថ្ងៃតែម្ដង**; `alreadyProcessed` true តាំងពីដងទី ២។

**Acceptance:** សាកល្បង webhook ស្ទួន → ចំនួនថ្ងៃមិនផ្លាស់ប្ដូរ។

---

### 🔴 F3 — ដក Fallback QR ក្លែងក្លាយ

**បញ្ហា:** Gateway ខូច → បង្កើត QR ពី `KHQR:LORNDAVID:ORDER:...` តាម `api.qrserver.com` ដែលមិនអាចទូទាត់បាន។

**ឯកសារ:** `backend/src/services/paymentService.js:74-79`, `handlers/commands/payment.js:170-173`

**ការផ្លាស់ប្ដូរ:**

```js
if (!qrImage) {
  await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
  return {
    success: false,
    errorCode: 'PAYMENT_GATEWAY_UNAVAILABLE',
    error: 'មិនអាចភ្ជាប់ Payment Gateway បានទេ',
  };
}
```

ក្នុង `selectPlanHandler` បង្ហាញសារខ្មែរ + ប៊ូតុង Admin ជំនួសរូប QR៖

```
⚠️ ប្រព័ន្ធទូទាត់កំពុងជួបបញ្ហាបច្ចេកទេស
សូមព្យាយាមម្ដងទៀតក្នុងរយៈពេលប៉ុន្មាននាទី ឬទាក់ទង Admin ដោយផ្ទាល់។
[🔄 ព្យាយាមម្ដងទៀត] [📞 ទំនាក់ទំនង Admin]
```

**Acceptance:** Mock gateway ឱ្យ throw → គ្មាន QR ត្រូវផ្ញើ; Payment = `FAILED`; user ទទួលសារណែនាំ។

---

### 🟠 F11 — Rate Limiting

**ឯកសារ:** `backend/src/api/server.js`

```js
import rateLimit from 'express-rate-limit';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  skip: () => process.env.NODE_ENV === 'test',
  message: { success: false, error: 'ព្យាយាមច្រើនដងពេក សូមរង់ចាំ ១៥ នាទី' },
});

app.use('/api', rateLimit({ windowMs: 60 * 1000, max: 300, skip: () => process.env.NODE_ENV === 'test' }));
app.use('/api/auth/login', loginLimiter);
```

**Acceptance:** ព្យាយាម login ខុស ៦ ដង → ដងទី ៦ តប **429**។

---

### 🟠 F5 — Subscription Expiry

**បញ្ហា:** MONTHLY ផុតកំណត់នៅតែ `ACTIVE` → ស្ថិតិ VIP និង filter ខុស។

**ការផ្លាស់ប្ដូរ ៣ ចំណុច:**

1. Service ថ្មីក្នុង `paymentService.js`:

```js
export const expireSubscriptions = async ({ now = new Date() } = {}) => {
  const result = await prisma.subscription.updateMany({
    where: { status: 'ACTIVE', planType: 'MONTHLY', expireDate: { lt: now } },
    data: { status: 'EXPIRED' },
  });
  return { expiredCount: result.count };
};
```

2. Timer ក្នុង `index.js` — រាល់ **១ ម៉ោង** (`.unref()` ដូច timer ដទៃ)។

3. កែ query ទាំង ២ កន្លែងឱ្យពិនិត្យពេលវេលា:

```js
// stats.js — vipSubscribers
prisma.subscription.count({
  where: { status: 'ACTIVE', OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: new Date() } }] },
});

// users.js — filter=VIP
where.subscriptions = {
  some: { status: 'ACTIVE', OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: new Date() } }] },
};
```

**Acceptance:** បង្កើត subscription MONTHLY ដែល `expireDate` ព្រអតីត → `stats.vipSubscribers` មិនរាប់បញ្ចូល។

---

### 🟠 F10 — Decimal Money

**ឯកសារ:** `prisma/schema.prisma:66`

```prisma
amount Decimal @db.Decimal(10, 2) @map("amount")
```

**ផលប៉ះពាល់:** Prisma ត្រឡប់ `Decimal` object — `JSON.stringify` ចេញជា string។ ត្រូវប្ដូរកន្លែងទាំងនេះ៖

| ឯកសារ | ការកែ |
|---|---|
| `stats.js:41,59` | `Number(paymentAgg._sum?.amount ?? 0)` |
| `payment.js:169` | `Number(revenueAgg?._sum?.amount ?? 0)` |
| `paymentService.js:53` | `amount: Number(amount)` ពេលផ្ញើទៅ gateway |
| `channelService.js:390` | `Number(payment?.amount ?? ...)` (មានរួច) |

**Migration:** `npx prisma migrate dev --name money_to_decimal` → ពិនិត្យ SQL → commit។

**Rollback:** បើមានបញ្ហា → `ALTER TABLE payments ALTER COLUMN amount TYPE double precision`។

---

### 🟠 F4 + F8 — Dev Proxy & Env Docs

```js
// vite.config.js
proxy: { '/api': { target: process.env.VITE_API_TARGET || 'http://localhost:5000', changeOrigin: true } }
```

`.env.example` ថ្មី (backend) — បន្ថែម ១២ variables ដែលខ្វះ រួចដាក់ comment ខ្មែរពន្យល់ម្នាក់ៗ។

**Acceptance:** `cp .env.example .env` + ដាក់ BOT_TOKEN → `npm run dev` (backend) + `npm run dev` (frontend) → Dashboard ទាញទិន្នន័យបានដោយគ្មាន CORS/proxy error។

---

### 🟠 F6 + F18 — Cleanup & Retention

| ការកែ | ទីតាំង |
|---|---|
| ដក `await cleanupExpiredPayments()` ចេញពី `GET /api/payment/list` | `api/routes/payment.js:109` |
| ប្ដូរ retention `FAILED` ពី "ដើមថ្ងៃ" → **៩០ ថ្ងៃ** | `paymentService.js:387-392` |

```js
const retentionCutoff = new Date(nowMs - 90 * 24 * 60 * 60 * 1000);
const deleteResult = await prisma.payment.deleteMany({
  where: { status: 'FAILED', createdAt: { lt: retentionCutoff } },
});
```

---

### 🟠 F7 — Background Job Queue

**ជម្រើស queue (ត្រូវសម្រេច):**

| ជម្រើស | អត្ថប្រយោជន៍ | គុណវិបត្តិ |
|---|---|---|
| **pg-boss** (Postgres-backed) | គ្មាន infrastructure ថ្មី; ប្រើ Postgres ដែលមានស្រាប់ | ត្រូវការ table `pgboss`; throughput ក្រោម Redis |
| **BullMQ + Redis** | throughput ខ្ពស់, UI (Bull Board) | ត្រូវបន្ថែម Redis service ក្នុង compose |
| **Sync + chunking** | គ្មាន dependency ថ្មី | HTTP នៅតែយូរ; មិនអាច retry បានល្អ |

**លំហូរ (បើជ្រើស pg-boss):**

```
POST /api/broadcast/send
  → បង្កើត BroadcastLog (status RUNNING)
  → boss.send('broadcast.send', { logId, message, targetGroup, ... })
  → តប 202 { jobId, logId }

Worker:
  boss.work('broadcast.send', async (job) => {
    // loop ផ្ញើ + update sentCount រៀងរាល់ 50 នាក់
    // បើ Telegram 429 → throw → pg-boss retry (backoff)
  })

GET /api/broadcast/jobs/:logId
  → { status: RUNNING|DONE|FAILED, sentCount, failedCount, total }
```

**ត្រូវការ field ថ្មីក្នុង `broadcast_logs`:** `status` (`RUNNING|DONE|FAILED`), `total` (Int)។ → migration។

**Acceptance:** បញ្ជូនទៅ ៥,០០០ users → API តប **202 ក្នុង < 1s**; dashboard បង្ហាញ progress រាល់ 3s; បើ Telegram 429 → job retry ដោយមិនផ្ញើសារស្ទួន។

---

### 🟡 F15 — Channels Pagination & Negative Cache

```js
// GET /api/channels?page=1&limit=20
const { page, limit, skip, search } = parsePaginationParams(req.query);
// ... findMany({ skip, take: limit }) + buildPaginationMeta

// Negative cache TTL ៥ នាទី
const failedChatCache = new Map(); // channelId -> expiresAt
```

**Acceptance:** បើ channel ត្រូវ Ban → `getChat()` ហៅតែ ១ ដងក្នុង ៥ នាទី ទោះ dashboard poll ១០s។

---

### 🟡 F16 — Prisma Migrations

```dockerfile
# backend/Dockerfile (ជំនួស)
CMD ["sh", "-c", "npx prisma migrate deploy && node src/index.js"]
```

បង្កើត `backend/prisma/migrations/` ដំបូងដោយ `npx prisma migrate dev --name init` លើ DB ទទេ។

**Acceptance:** Container ថ្មីចាប់ផ្ដើមលើ DB ទទេ → schema ត្រូវបានបង្កើតដោយ migrations; `_prisma_migrations` table មានកំណត់ត្រា។

---

### 🟡 F12 — HTTP Hardening & Logging

```js
import helmet from 'helmet';
app.use(helmet());
// CORS: បើ NODE_ENV=production ត្រូវការ CORS_ORIGIN ជាកំណត់ មិនអនុញ្ញាត '*'
```

- `GET /api/health` → `{ status, db: 'up|down', bot: 'running|stopped', uptime }`
- pino logger ជាមួយ `req.id` (crypto.randomUUID) — ជំនួស `console.log` ក្នុង routes។

---

### 🟡 F19 — Expiry Reminder

Cron រាល់ថ្ងៃ **09:00 Asia/Phnom_Penh**:

```js
const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
const expiring = await prisma.subscription.findMany({
  where: { status: 'ACTIVE', planType: 'MONTHLY', expireDate: { gt: new Date(), lte: soon } },
  include: { user: true },
});
// ផ្ញើសាររំលឹក + ប៊ូតុង "បន្ត $1/ខែ"
```

ត្រូវការ field `lastRemindedAt DateTime?` ក្នុង `subscriptions` → migration។

---

### 🟡 F13/F14/F24/F25 — Cleanup

| # | ការកែ |
|---|---|
| F13 | លុប `frontend-admin-dashboard/src/components/VerifyPaymentPage.jsx` (គ្មាន import) |
| F14 | បន្ថែម field `photoUrl` ក្នុង `BroadcastTab` modal (URL ឬ Upload → data URL) |
| F24 | `config/bot.js` → `if (!botToken) { console.error(...); process.exit(1); }` |
| F25 | Mark `POST /api/payment/channel/migrate` ជា deprecated ក្នុង comment + README; រក្សាទុក ១ release រួចលុប |

---

## ៣. ការធ្វើតេស្ត (Test Plan)

| កម្រិត | អ្វីថ្មី |
|---|---|
| Unit | webhook auth ៥ cases, idempotency ៣ cases, gateway-down ២ cases, expiry queries ២ cases |
| Integration (supertest) | users CRUD, broadcast 202 + job status, 401 matrix, pagination shape |
| Manual | login rate limit, dev proxy, QR ពិតមួយដង, recovery flow |

**គោលដៅ:** ≥ **110 tests** (ពី ៩៤) និង pass 100% មុន merge។

---

## ៤. ការផ្លាស់ប្ដូរដែលប៉ះពាល់ (Breaking Changes)

| # | ការផ្លាស់ប្ដូរ | ផលប៉ះពាល់ | ដំណោះស្រាយ |
|---|---|---|---|
| B1 | `activateSubscription` ត្រឡប់ `alreadyProcessed` | Caller ត្រូវពិនិត្យ flag | Update ៣ callers ក្នុង commit តែមួយ |
| B2 | `Payment.amount` Float → Decimal | JSON ចេញជា string បើមិន convert | Convert គ្រប់កន្លែង (តារាងក្នុង F10) |
| B3 | Gateway ខូច → បដិសេធការបង់ប្រាក់ | User មិនអាចទិញពេល gateway down | សារណែនាំ + Admin contact (ដោយចេតនា) |
| B4 | `POST /api/broadcast/send` → 202 | Frontend ត្រូវ poll job status | Update `BroadcastTab` ក្នុង commit តែមួយ |
| B5 | `broadcast_logs` + `subscriptions` បន្ថែម column | ត្រូវការ migration | `prisma migrate deploy` ស្វ័យប្រវត្តិក្នុង Docker |
| B6 | `PAYMENT_WEBHOOK_SECRET` ក្លាយជាចាំបាច់ | Deploy ដែលគ្មាន secret → webhook បដិសេធ | កំណត់ secret មុន deploy |

---

## ៥. និយមន័យនៃការបញ្ចប់ (Definition of Done)

ការកែមួយត្រូវបានចាត់ថាចប់ លុះត្រាតែ៖

- [ ] កូដត្រូវបានកែតាម spec ខាងលើ
- [ ] Test ថ្មីត្រូវបានបន្ថែម និង **pass**
- [ ] Test ចាស់ទាំង ៩៤ នៅតែ pass (គ្មាន regression)
- [ ] `vite build` ជោគជ័យ
- [ ] `SPEC.md` ត្រូវបាន update (សម្គាល់ថា F# បានកែ)
- [ ] Commit message ច្បាស់ (ឧ. `fix(payment): enforce webhook secret and amount check (F1)`)

---

## ៦. អ្វីដែលខ្ញុំនឹងមិនធ្វើដោយគ្មានការអនុញ្ញាត

- ❌ មិនលុប ឬប្ដូរ database ពិតរបស់អ្នក
- ❌ មិន force push ឬ rewrite git history
- ❌ មិនប្ដូរ `.env` ពិត (បង្កើតតែ `.env.example`)
- ❌ មិន deploy ទៅ server
- ❌ មិនដំឡើង dependency ថ្មី (rate-limit, helmet, pino, pg-boss) ដោយគ្មានការយល់ព្រម

---

## ៧. កំណត់ត្រាការកែ (Fix Log)

Branch៖ `fix/p0-security` (បង្កើតចេញពី `feature-bot-commands-menu`)

| # | ការកែ | Commit | ឯកសារដែលបានប្ដូរ | Tests |
|---|---|---|---|---|
| F1 | Webhook secret ជាចាំបាច់ + verify amount + 404 unknown order | `a33085e` | `api/routes/payment.js`, `tests/webhookSecurity.test.js`, `tests/auth.test.js` | +7 |
| F2 | Atomic claim + `alreadyProcessed` | `d5b82ef` | `services/paymentService.js`, `api/routes/payment.js`, `handlers/commands/payment.js`, `tests/paymentIdempotency.test.js` | +4 |
| F3 | ដក fallback QR ក្លែងក្លាយ + សារណែនាំ | `a9e05f9` | `services/paymentService.js`, `handlers/commands/payment.js`, `tests/paymentGatewayFailure.test.js` | +4 |
| F1b | ចុះឯកសារ `PAYMENT_WEBHOOK_SECRET` + បន្ថែមទៅ docker-compose | `733b9bc` | `.env.example`, `backend/.env.example`, `docker-compose.yml` | — |
| F4 + F8 | Vite proxy → 5000 (`VITE_API_TARGET`), env examples ពេញលេញ, compose ផ្ញើ channel ids/CORS/TZ | `fd3ada5` | `vite.config.js`, `.env.example` ×2, `docker-compose.yml` | — |
| F10 | `Payment.amount` → `Decimal(10,2)` + convert ជា JSON number | `adf26ab` | `schema.prisma`, `routes/stats.js`, `routes/payment.js`, `tests/moneyDecimal.test.js` | +3 |
| F5 | `expireSubscriptions()` + timer រាល់ម៉ោង + query VIP គិត expireDate | `7a4c41f` | `services/paymentService.js`, `index.js`, `routes/stats.js`, `routes/users.js`, `tests/subscriptionExpiry.test.js` | +4 |
| F6 | ដក cleanup ចេញពី `GET /api/payment/list` | `66cab6e` | `routes/payment.js`, `tests/paymentListNoCleanup.test.js` | +1 |
| F11 | `express-rate-limit`: login 5/15min, API 300/min | `1b47ecc` | `api/server.js`, `package.json`, `tests/rateLimit.test.js` | +3 |
| F7 | Broadcast/Video fan-out → pg-boss queue, 202 + job status, 429 retry | `4ec66b8` | `services/jobQueue.js`, `utils/telegramRetry.js`, `routes/broadcast.js`, `routes/thumbnails.js`, `schema.prisma`, `index.js` | +10 |
| F18 | រក្សា FAILED payment ៩០ ថ្ងៃ (`PAYMENT_FAILED_RETENTION_DAYS`) | `c0ee4bb` | `services/paymentService.js`, `tests/paymentLifecycle.test.js` | +1 |
| F15 | Channel pagination + negative cache ៥ នាទីសម្រាប់ getChat | `d471f70` | `routes/channels.js`, `services/channelService.js`, `tests/channelPagination.test.js` | +3 |
| F16 | `prisma migrate deploy` ជំនួស `db push` + initial migration + baseline | `3f9a016` | `prisma/migrations/**`, `Dockerfile`, `README.md` | — |
| F21 + F22 | helmet, CORS allow-list, pino + request ID, health check ពិតប្រាកដ | `2da9742` | `api/server.js`, `package.json`, `tests/httpHardening.test.js` | +6 |
| F19 | Cron រំលឹកផុតកំណត់ប្រចាំថ្ងៃ (`renewalRemindedAt`) | `695882b` | `services/subscriptionReminderService.js`, `index.js`, `schema.prisma`, migration ថ្មី | +7 |
| F13/14/24/25 | លុប `VerifyPaymentPage`, photoUrl ក្នុង Broadcast, BOT_TOKEN guard, deprecate migrate | `b9e2648` | `config/bot.js`, `routes/payment.js`, `BroadcastTab.jsx`, `tests/deprecatedRoutes.test.js` | +3 |
| F26 | Integration tests + backfill `broadcast_logs.status/total` + users 400 | `beb7f55` | `tests/integration.test.js`, migration ថ្មី, `routes/users.js` | +14 |

**លទ្ធផលសាកល្បង៖** `npm test` → **151 tests / 35 suites — pass 100%** (ពី ៨១ មុនការកែ)។ Frontend៖ **13 tests pass**, `vite build` ជោគជ័យ (307 KB / gzip 86 KB)។

### 🔎 Bug ជាក់ស្តែងដែលរកឃើញពេលធ្វើ Integration Tests (F26)

`broadcast_logs.status` និង `total` **មិនមាន** ក្នុង Database ផ្ទះបាយ (បង្កើតពី `db push` ជំនាញចាស់) → `GET /api/broadcast/logs` តប **500**។ ដោះស្រាយដោយ migration `20261201120000_broadcast_log_status_total` (ប្រើ `IF NOT EXISTS` ដើម្បីសុវត្ថិភាពទាំង DB ថ្មី និងចាស់)។

> ⚠️ នេះជាមូលហេតុដែល **Baseline (F16) មិនគ្រប់គ្រាន់តែឯង** — ត្រូវរត់ `prisma migrate deploy` បន្ទាប់ពី pull ដើម្បីទទួល columns ថ្មី។

### ⚠️ ជំហានចាំបាច់មុន Deploy (ដោយសារ F1)

1. កំណត់ `PAYMENT_WEBHOOK_SECRET` (string ចៃដន្យវែង ≥ ៣២ តួ) ក្នុង `.env`។
   ```bash
   openssl rand -hex 32
   ```
2. កំណត់ header `x-webhook-secret` នៅខាង Payment Gateway (lorndavid.online) ឱ្យត្រូវនឹងតម្លៃនេះ។
3. បើមិនកំណត់ → Webhook តប **503** (ការទូទាត់តាម Webhook នឹងមិន Activate ស្វ័យប្រវត្តិទេ ប៉ុន្តែប៊ូតុង "ពិនិត្យការទូទាត់" នៅតែដំណើរការ)។

---

*ឯកសារនេះជាកំណត់ត្រានៃការកែដែលបានបញ្ចប់។ សម្រាប់ជំហាន deploy សូមមើល `DEPLOY_WEBHOOK_SECRET.md` និង §៧ ខាងលើ។*
