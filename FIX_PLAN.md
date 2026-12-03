# ផែនការកែ — Telegram Bot NIKA

> ផ្អែកលើ `PROJECT_ANALYSIS.md` (ស្កេន ៣ ធ្នូ ២០២៦) · Branch ចាប់ផ្ដើម៖ `master` · Node 22 · PostgreSQL 16

---

## ស្ថានភាពអនុវត្ត (ធ្វើបច្ចុប្បន្នភាព ៣ ធ្នូ ២០២៦)

Branch៖ **`fix/production-hardening`** — ជំហាន ០, P0 ទាំង ៤, P1 ទាំង ៤ និង **P2 ៦.៥/៨** បានបញ្ចប់។

បានបញ្ចប់ក្នុង P2៖ 3.3 (enums), 3.4 (HMAC webhook), 3.5 (pino logger), 3.6 backend+frontend (httpOnly cookie), 3.7 (healthchecks), 3.8 + 3.8b (backup) និង **ពាក់កណ្ដាលនៃ 3.1** (ដក shared state ចេញជា `channelState.js`)។
នៅសល់៖ ការបំបែក `channelService.js` បន្ថែមទៀត និង 3.2 (`ThumbnailsTab.jsx`)។

| Commit    | ការងារ                                                   | ស្ថានភាព |
| --------- | -------------------------------------------------------- | -------- |
| `8af12da` | feat: ban middleware + 1-day free trial (ការងារ WIP ដើម) | ✅        |
| `fb98d2e` | docs: project analysis + remediation plan                | ✅        |
| `80edcda` | test: isolate episodeService suite from the real DB      | ✅        |
| `d4a0e08` | fix(compose): DB credentials from env                    | ✅        |
| `b38701c` | fix(api): honor X-Forwarded-For behind reverse proxy     | ✅        |
| `55aa58a` | fix(compose): pass every documented env var              | ✅        |
| `d05fac3` | fix(api): mask internal error details in production      | ✅        |
| `58d9770` | docs: record P0 completion status                        | ✅        |
| `09c0c9d` | test: run backend suites serially                        | ✅        |
| `e6f7236` | test(frontend): add test script + refresh stale tabs     | ✅        |
| `fa9989b` | chore(backend): add eslint + fix findings                | ✅        |
| `c68ccd0` | chore(frontend): add eslint + drop unused React imports  | ✅        |
| `d2112c1` | ci: GitHub Actions workflow                              | ✅        |
| `f5c6893` | docs: record P1 completion status                        | ✅        |
| `9e99399` | fix(compose): healthchecks for backend + frontend        | ✅        |
| `6d3af39` | feat(ops): DB backup script (retention + S3)             | ✅        |
| `15927ec` | feat(payment): optional HMAC webhook signature           | ✅        |
| `85aa8b9` | feat(ops): scheduled pg_dump backup service              | ✅        |
| `7f3836e` | feat(db): enums for critical columns + amount precision  | ✅        |
| `26391b0` | fix(bot): launch មិន await + health រាយការណ៍ bot ត្រឹមត្រូវ | ✅        |
| `212bfc1` | feat(auth): httpOnly cookie + logout endpoint (backend)   | ✅        |
| `8430725` | feat(auth): dashboard ប្រើ httpOnly cookie (frontend)      | ✅        |
| `eded5d1` | fix(auth): កុំដាក់ `Secure` លើ HTTP (dev login ដំណើរការ)   | ✅        |
| `797a67b` | feat(logging): ជំនួស `console.*` ៩០ កន្លែង ដោយ pino logger   | ✅        |
| `13235c1` | refactor(channels): ដក shared channel state ទៅ `channelState`  | ✅        |

**លទ្ធផលផ្ទៀងផ្ទាត់ (ចុងក្រោយ — ៣ ធ្នូ ២០២៦)៖**

- Backend tests៖ **១៩៥ ឆ្លង / ០ ធ្លាក់** (៣៨ suites) — កើនពី ១៨៧ បន្ទាប់ពីបន្ថែម test cookie/HTTP
- Frontend tests៖ **១៣ ឆ្លង / ០ ធ្លាក់**
- Lint៖ backend (`eslint src tests`) និង frontend — **០ error / ០ warning**
- `grep -rn "console\.\(log\|error\|warn\|info\|debug\)" backend/src` → **០** (ពី ១០៦)
- Live stack៖ `nika_backend (healthy)`, `nika_frontend_dashboard (healthy)`, `nika_postgres (healthy)`, `nika_backup (up)`
- `/api/health` តាម nginx :3100 → `{"status":"ok","database":"ok","bot":"ok: @nika_plus_bot","jobQueue":"ok (2 workers)"}`
- Cookie E2E៖ login http → គ្មាន `Secure`, `/me` 200; `COOKIE_SECURE=true` → មាន `Secure`; logout → cookie ត្រូវលុប
- `GET /api/channels` តាម API ពិត → ជោគជ័យ (បញ្ជាក់ថា state loading ក្រោយ refactor នៅដំណើរការ)
- Migration enums៖ សាកល្បងលើ DB ច្បាប់ចម្លងជាមុន (drift = 0) រួចអនុវត្តលើ DB ពិត; `prisma migrate status` = "up to date"; ទិន្នន័យគង់វង្ស
- Backup៖ `backups/nika_vip_bot_db-*.sql.gz` (352 KB, ២៤ tables) ចូល volume `backups_data`
- `grep error.message backend/src/api/routes/` → **០**
- Working tree៖ ស្អាត (លើកលែង `FIX_PLAN.md` ដែលកំពុងកែ)

### P2 ដែលនៅសល់ (២ ចំណុច)

| # | ការងារ | ហានិភ័យ | ហេតុផលដែលមិនទាន់ធ្វើ |
| --- | --- | --- | --- |
| 3.1 | បំបែក `channelService.js` (១,៣២៨ LOC) បន្ថែម → `videoPosting.js`, `channelRecovery.js` | 🟡 មធ្យម | ជំហានទី ១ បានរួចហើយ (state ដាក់ក្នុង `channelState.js`) — ការបំបែកបន្តទាមទារការផ្លាស់ function ជាក្រុម ព្រោះ `videoPosting` ពឹងលើ getters ជាច្រើន |
| 3.2 | បំបែក `ThumbnailsTab.jsx` (៨៥៤ LOC) → `VideoForm`, `VideoTable`, `VideoPreview` | 🟡 មធ្យម | ត្រូវការការផ្ទៀងផ្ទាត់ដោយភ្នែក (UI) — គ្មាន E2E test |

### ✅ 3.1 ជំហានទី ១ — ដក Shared State (បានបញ្ចប់)

`channelService.js` ធ្លាប់កាន់ state ក្នុង module (៥ channel ids + ៣ caches + negative cache) ដែលធ្វើឱ្យមិនអាចបំបែកឯកសារបាន។ បានដកទៅ **`backend/src/services/channelState.js`** (១៣៨ LOC)៖

- អថេរ៖ `vip`, `service`, `free`, `storage`, `backup` channel ids
- Cache៖ `publicInviteLinkCache`, `channelDiscussionCache`, `chatLookupFailureCache` (negative cache ៥ នាទី)
- Getters/setters ទាំងអស់ + `clearChannelCaches()`

`channelService.js` **import និង re-export** អ្វីៗទាំងអស់ពី `channelState.js` — ដូច្នេះ importer ចាស់ (routes, handlers, tests) មិនត្រូវប្តូរ។ **ការបំបែកបន្ថែមត្រូវរក្សាគំរូ re-export នេះ** ដើម្បីកុំបំបែក import។


**ចំណាំលើ 3.3 (enums)៖** បម្លែងតែ ៥ វាលដែលមានឥទ្ធិពលលើលុយ និងការចូលដំណើរការ (`PlanType`, `SubscriptionStatus`, `PaymentStatus`, `ChannelRole`, `ChannelStatus`)។ ចាកចេញជា String ដោយចេតនា៖ `UserState.currentState` (អាចទទួល state ពី parameter), `sendAs`, `mediaType`, `targetGroup` (មិនមាន literal កំណត់ច្បាស់)។

**រកឃើញបន្ថែម៖** `payments.amount` ក្នុង DB ពិតជា **`double precision`** មិនមែន `DECIMAL(10,2)` ដូច schema — មកពី DB ត្រូវ baseline ជាមួយ init migration ដោយមិនបានរត់វា។ បានកែជា `DECIMAL(10,2)` ក្នុង migration `20261203140100` (លុយលែងជា float)។

**រកឃើញបន្ថែម (ពេល rebuild stack)៖**

1. `await bot.launch()` — Telegraf 4 ប្រើ long-polling loop ដែល **មិន resolve** ដូច្នេះ log "Bot ដំណើរការជោគជ័យ" មិនដែលពុះឡើយ (កូដក្រោយ launch នឹងមិនដំណើរការ)។ កែដោយ `getMe()` រួច `bot.launch().catch(...)` ដោយមិន await។
2. `/api/health` រាយការណ៍ `bot: not_ready` ខុស ព្រោះអាន `bot.telegram.botInfo` តែ Telegraf ដាក់នៅ `bot.botInfo`។ កែហើយ — ឥឡូវ `bot: ok: @nika_plus_bot`។

**ស្ថានភាព stack ក្រោយ rebuild៖** `docker compose up -d --build backend` → container **healthy**, `prisma migrate deploy` = "No pending migrations", API :5000, job queue 2 workers, Bot @nika_plus_bot កំពុង polling។

**រកឃើញពេលផ្ទៀងផ្ទាត់ 3.6-frontend (E2E តាម nginx :3100)៖** cookie ដំបូងមានទង់ `Secure` ព្រោះ `isCookieSecure()` មើលតែ `NODE_ENV=production` — ប៉ុន្តែ dev ចូលតាម `http://localhost:3100` ដូច្នេះ browser **មិនផ្ញើ cookie មកវិញ** → login នឹងបរាជ័យស្ងាត់ៗ (test មិនចាប់បាន ព្រោះ test ផ្ញើ cookie ដោយដៃ)។ កែ៖ `isCookieSecure(req)` មើល `req.secure` (គោរព `trust proxy`) លើកលែងតែ `COOKIE_SECURE` បង្ខំ។ ផ្ទៀងផ្ទាត់ពិត៖ `http` → គ្មាន `Secure` (login ចេញ 200, `/me` ២០០), `COOKIE_SECURE=true` → មាន `Secure`។

**អនុសាសន៍លំដាប់បន្ត៖** 3.1 (ជំហាន ២ — `videoPosting`/`channelRecovery`) → 3.2 (`ThumbnailsTab`)

**មូលហេតុពិតនៃ test flaky៖** test `episodeService` អាន DB ពិត ហើយ channel `-1005697585622` មាន status `BANNED` ក្នុង DB ម៉ាស៊ីនអភិវឌ្ឍន៍ → thread ត្រូវច្រោះចេញ។ ដោះដោយ stub `prisma.channel` ក្នុង `beforeEach` (មិនមែនបញ្ហា concurrency)។ បន្ថែម `--test-concurrency=1` ជាខែលបន្ទាប់បន្សំ។

**ចំណាំ P1៖**

- Test frontend មានភាពលែងសម័យ ២ ចំណុច (dashboard endpoints និង `ads-logs` ដែល Broadcast ត្រូវដកចេញ) — បានកែតាម implementation ពិត។
- ESLint ត្រូវ pin ជា **v9** ព្រោះ `eslint-plugin-react` មិនទាន់គាំទ្រ v10។
- ការលុប `import React` ចេញពី component ១២ ឯកសារ មិនប៉ះពាល់ output ទេ (automatic JSX runtime) — build hash ដូចដើម។

**មិនទាន់ធ្វើ (ត្រូវការការអនុញ្ញាត)៖** P2 ដែលនៅសល់ ២ ចំណុច (3.1 ជំហាន ២ និង 3.2)។  
**មិនទាន់ផ្ទៀងផ្ទាត់៖** CI workflow នឹងដំណើរការតែពេល push ទៅ GitHub ប៉ុណ្ណោះ (មិនទាន់មាន remote push ក្នុង branch នេះ)។

**មិនធ្វើក្នុងផែនការនេះ (ហួសវិសាលភាព hardening)៖** origin check លើ `POST /api/auth/logout` — បច្ចុប្បន្នពឹងលើ `SameSite=Strict` + `Content-Type: application/json`។ សាកល្បងពិតបានបញ្ជាក់ថា request ដែលមាន `Origin` បរទេសឆ្លើយ 200 (គ្មានការត្រួតពិនិត្យ origin) — ហានិភ័យទាប ព្រោះ logout មិនបង្ហូរទិន្នន័យ។

**ចំណាំ 3.5 (pino)៖** log ឥឡូវជា JSON លុះត្រាតែ `LOG_PRETTY=true`។ ក្នុង test env level ក្លាយជា `silent` ស្វ័យប្រវត្តិ (`NODE_TEST_CONTEXT`) ដើម្បីកុំឱ្យ suite ពេញដោយ JSON។ Logger មាន proxy ដែលបំពេញ `{key}` ក្នុងសារ ព្រោះ pino មិន interpolate ដោយខ្លួនឯង — ដូច្នេះសារខ្មែរនៅអានបានដូចដើម។

---

## ០. គោលការណ៍អនុវត្ត

1. **មួយ commit = មួយបញ្ហា** — ងាយ revert ពេលមានបញ្ហា។
2. **មិនប្តូរ behavior ជាសាធារណៈ** — API contract ត្រូវដូចដើម (លើកលែងការលាក់ `error.message` ក្នុង production)។
3. **Test ត្រូវឆ្លងមុន និងក្រោយ** រាល់ជំហាន។
4. **Fail-safe** — ការកំណត់ខុសត្រូវបដិសេធការចាប់ផ្ដើម ជាជាងដំណើរការដោយសម្ងាត់។
5. **មិនរួមបញ្ចូលការងារ WIP** (ban/free-trial) ចូល commit កែនេះទេ — commit ដាច់មុន។

---

## ជំហានទី ០ — ត្រៀម (២០ នាទី)

| #   | ការងារ                                                                                                       | Command                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 0.1 | កត់ត្រា baseline                                                                                             | `cd backend && NODE_ENV=test npm test` → ១៧៨ ឆ្លង / ២ ធ្លាក់ (flaky)                                                |
| 0.2 | Commit ការងារ WIP ជា ២ commit                                                                                | `git add backend/src/middlewares/bannedUser.js ...` → `feat(users): ban middleware` និង `feat(payment): free trial` |
| 0.3 | បង្កើត branch                                                                                                | `git checkout -b fix/production-hardening`                                                                          |
| 0.4 | បន្ថែម `POSTGRES_PASSWORD` ក្នុង `.env` (តម្លៃដូចបច្ចុប្បន្ន `postgrespassword` ដើម្បីកុំឱ្យ volume ចាស់បែក) | កែ `.env`                                                                                                           |

> ⚠️ **សំខាន់៖** បើ volume `postgres_data` មានស្រាប់ ការប្តូរ `POSTGRES_PASSWORD` **មិន** ប្តូរ password ពិតក្នុង DB ទេ។ ត្រូវរត់៖
>
> ```bash
> docker compose exec postgres psql -U postgres -c "ALTER USER postgres WITH PASSWORD 'newpass';"
> ```
>
> រួចទើបកែ `.env`។

---

## ជំហានទី ១ — P0 (កែមុន Deploy) ~៤ ម៉ោង

### 1.1 ដក Secret ចេញពី `docker-compose.yml`

**បញ្ហា៖** `POSTGRES_PASSWORD: postgrespassword` និង `DATABASE_URL` សរសេរត្រង់ (lines 8–10, 33)។

**កែ៖**

```yaml
  postgres:
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-postgres}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?POSTGRES_PASSWORD ត្រូវកំណត់ក្នុង .env}
      POSTGRES_DB: ${POSTGRES_DB:-nika_vip_bot_db}
```

```yaml
  backend:
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER:-postgres}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB:-nika_vip_bot_db}?schema=public
```

|                                                                                                                                    |                                              |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **ផ្ទៀងផ្ទាត់៖** `docker compose config` (ត្រូវបរាជ័យបើគ្មាន `POSTGRES_PASSWORD` — នេះជាការត្រឹមត្រូវ) រួច \`docker compose config | grep DATABASE_URL`ត្រូវបង្ហាញតម្លៃពី`.env\`។ |

**DoD៖** គ្មាន password ក្នុង git diff ទៀតទេ។

---

### 1.2 បន្ថែម `trust proxy` (កំហុស Rate Limit ធ្ងន់ធ្ងរ)

**បញ្ហា៖** `backend/src/api/server.js` គ្មាន `app.set('trust proxy')`។ នៅក្រោយ ALB/Nginx គ្រប់ request មាន IP តែមួយ → rate limit រាប់រួម → user ពិតជួប 429។

**កែ** (បន្ថែមបន្ទាប់ពី `const app = express();` ប្រហែល line 95)៖

```js
// នៅក្រោយ Reverse Proxy (ALB/Nginx) ត្រូវអាន IP ពិតពី X-Forwarded-For
const trustProxy = process.env.TRUST_PROXY;
if (trustProxy) {
  app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
}
```

បន្ថែមក្នុង `.env.example` និង compose៖

```
TRUST_PROXY=1
```

(ក្នុង local dev ទុកទទេ — មិនអាន header ក្លែងក្លាយ)

**ផ្ទៀងផ្ទាត់៖** បន្ថែម test ក្នុង `tests/httpHardening.test.js`៖ ផ្ញើ request ពី `X-Forwarded-For: 1.2.3.4` ពីរ IP ខុសគ្នា ត្រូវមាន counter ដាច់គ្នា (មិនរាប់រួម)។

**DoD៖** test ថ្មីឆ្លង; `req.ip` ក្នុង log បង្ហាញ IP អ្នកប្រើ។

---

### 1.3 បំពេញ Env ដែលខ្វះក្នុង Compose

**បញ្ហា៖** អថេរទាំងនេះមានក្នុង `.env.example` និងកូដ ប៉ុន្តែ compose មិន pass ចូល container → ប្រើ default ស្ងាត់ៗ។

| Env                                         | Default បច្ចុប្បន្ន | ផលប៉ះពាល់បើខ្វះ                              |
| ------------------------------------------- | ------------------- | -------------------------------------------- |
| `S3_*` (៦)                                  | ទទេ                 | Thumbnail ក្លាយជា Base64 ក្នុង DB → DB ឡើងធំ |
| `LOG_LEVEL`                                 | `info`              | មិនអាចបញ្ចុះ/លើក log ក្នុង production        |
| `PAYMENT_FAILED_RETENTION_DAYS`             | `90`                | មិនអាចកំណត់រយៈពេលរក្សាសវនកម្ម                |
| `SUBSCRIPTION_REMINDER_DAYS`                | `3`                 | មិនអាចកំណត់ចំនួនថ្ងៃរំលឹក                    |
| `AUTO_DELETE_SERVICE_MESSAGES`              | `true`              | មិនអាចបិទ moderation                         |
| `FREE_AD_FOOTER_ENABLED` / `_TEXT` / `_URL` | `true`              | មិនអាចបិទ footer ពាណិជ្ជកម្ម                 |
| `PAYMENT_QR_COOLDOWN_MS`                    | `30000`             | មិនអាចកែ cooldown QR                         |

**កែ៖** បន្ថែមក្នុង block `environment:` របស់ `backend` (បន្ទាប់ពី line 44)៖

```yaml
      LOG_LEVEL: ${LOG_LEVEL:-info}
      TRUST_PROXY: ${TRUST_PROXY:-}
      PAYMENT_FAILED_RETENTION_DAYS: ${PAYMENT_FAILED_RETENTION_DAYS:-90}
      PAYMENT_QR_COOLDOWN_MS: ${PAYMENT_QR_COOLDOWN_MS:-30000}
      SUBSCRIPTION_REMINDER_DAYS: ${SUBSCRIPTION_REMINDER_DAYS:-3}
      AUTO_DELETE_SERVICE_MESSAGES: ${AUTO_DELETE_SERVICE_MESSAGES:-true}
      FREE_AD_FOOTER_ENABLED: ${FREE_AD_FOOTER_ENABLED:-true}
      FREE_AD_FOOTER_TEXT: ${FREE_AD_FOOTER_TEXT:-}
      FREE_AD_FOOTER_URL: ${FREE_AD_FOOTER_URL:-}
      S3_ENDPOINT: ${S3_ENDPOINT:-}
      S3_REGION: ${S3_REGION:-auto}
      S3_BUCKET: ${S3_BUCKET:-}
      S3_ACCESS_KEY_ID: ${S3_ACCESS_KEY_ID:-}
      S3_SECRET_ACCESS_KEY: ${S3_SECRET_ACCESS_KEY:-}
      S3_PUBLIC_URL: ${S3_PUBLIC_URL:-}
```

**ចំណាំ៖** `NODE_ENV` **មិនចាំបាច់** — `backend/Dockerfile` line 20 កំណត់ `ENV NODE_ENV=production` ស្រាប់។

|                                                                                     |                       |
| ----------------------------------------------------------------------------------- | --------------------- |
| **DoD៖** `docker compose config` បង្ហាញគ្រប់អថេរ; \`docker compose exec backend env | grep S3\_\` មានតម្លៃ។ |

---

### 1.4 លាក់ `error.message` ក្នុង API Response

**បញ្ហា៖** catch block ក្នុង route ផ្ញើ `error.message` ត្រង់ៗ — **២៦ កន្លែង**៖

| ឯកសារ                  | ចំនួន |
| ---------------------- | ----- |
| `routes/thumbnails.js` | ១០    |
| `routes/channels.js`   | ៧     |
| `routes/users.js`      | ៥     |
| `routes/payment.js`    | ៣     |
| `routes/stats.js`      | ១     |

ពួកនេះឆ្លងកាត់ central error handler ក្នុង `server.js` (ដែល mask ក្នុង production) → លេចឈ្មោះ table/query/path។

**កែ — ជំហាន ១៖** បង្កើត `backend/src/utils/httpError.js`

```js
/**
 * ឆ្លើយតបកំហុស API ដោយមិនលាក់ព័ត៌មានខាងក្នុងក្នុង production។
 */
export const sendServerError = (req, res, error, fallbackMessage = 'មានបញ្ហាខាងក្នុង system') => {
  const status = Number(error?.status || error?.statusCode) || 500;
  if (req?.log) req.log.error({ err: error }, 'API route error');
  else console.error('❌ API route error:', error?.message);

  const isProd = process.env.NODE_ENV === 'production';
  res.status(status).json({
    success: false,
    error: isProd ? fallbackMessage : error?.message || fallbackMessage,
    requestId: req?.id,
  });
};
```

**ជំហាន ២៖** ជំនួសគ្រប់ `catch (error) { ... res.status(500).json({ success:false, message: error.message }) }` ដោយ៖

```js
  } catch (error) {
    return sendServerError(req, res, error);
  }
```

**ជំហាន ៣៖** បន្ថែម test `tests/errorMasking.test.js`៖

- `NODE_ENV=production` → response មិនមានពាក្យ `prisma`/`ECONNREFUSED`/path ខាងក្នុង
- `NODE_ENV=test` → នៅតែបង្ហាញ message (ងាយ debug)
- response មាន `requestId` ត្រូវនឹង header `x-request-id`

**DoD៖** `grep -rn "error.message" backend/src/api/routes/` → ០ លទ្ធផល (លើកលែង log); test ថ្មីឆ្លង។

---

### ✅ Gate ចេញពី P0

```bash
cd backend && NODE_ENV=test npm test        # ≥ ១៧៨ ឆ្លង (២ flaky ត្រូវកែនៅ P1)
cd ../frontend-admin-dashboard && npm run build
cd .. && docker compose config > /dev/null  # ត្រូវឆ្លង
```

---

## ជំហានទី ២ — P1 (ស្ថេរភាព និងដំណើរការ) ~១ ថ្ងៃ

### 2.1 ដោះ Test Flaky (សំខាន់បំផុតក្នុងដំណាក់កាលនេះ)

**បញ្ហា៖** `npm test` ធ្លាក់ ២ ប៉ុន្តែខុសគ្នារាល់ដង (`webhookSecurity`, `episodeService`)។

**កែ — ជំហាន ១៖** `backend/package.json`

```json
"test": "node --test --test-concurrency=1"
```

**ជំហាន ២៖** ក្នុង `tests/episodeService.test.js` និង `tests/channelSync.test.js` បន្ថែម reset ក្នុង `beforeEach`៖

```js
import { clearChannelCaches } from '../src/services/channelService.js';
beforeEach(() => clearChannelCaches());
```

**ជំហាន ៣៖** រត់ ៥ ដងជាប់គ្នា៖ `for i in 1 2 3 4 5; do npm test; done` — ត្រូវឆ្លងទាំង ៥។

**DoD៖** គ្មាន failure ក្នុង ៥ រត់ជាប់គ្នា។

---

### 2.2 CI/CD (GitHub Actions)

បង្កើត `.github/workflows/ci.yml`៖

```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: |
            backend/package-lock.json
            frontend-admin-dashboard/package-lock.json
      - name: Backend install + generate
        working-directory: backend
        run: |
          npm ci
          npx prisma generate
      - name: Backend tests
        working-directory: backend
        env:
          NODE_ENV: test
        run: npm test
      - name: Frontend install + build
        working-directory: frontend-admin-dashboard
        run: |
          npm ci
          npm run build
```

> គ្មាន Postgres service ចាំបាច់ — `tests/integration.test.js` stub Prisma នៅ boundary (បានផ្ទៀងផ្ទាត់)។

**DoD៖** PR ដំបូងបង្ហាញ check ខៀវ។

---

### 2.3 Frontend Test Script

**បញ្ហា៖** `tests/dashboardHelpers.test.js` មាន តែ `package.json` គ្មាន `test` → មិនដែលរត់។

**កែ៖** `frontend-admin-dashboard/package.json`

```json
"test": "node --test tests/"
```

**DoD៖** `npm test` ក្នុង frontend ឆ្លង ១៣ tests។

---

### 2.4 Lint អប្បបរមា

- បន្ថែម `eslint` + `eslint.config.js` (flat config) ជាមួយ rule សំខាន់៖ `no-unused-vars`, `no-undef`, `no-console` (warn)
- បន្ថែម script `"lint": "eslint src"` ទាំង backend និង frontend
- **មិន** ត្រូវកែកូដទាំងអស់ភ្លាម — ដាក់ `no-console` ជា `warn` សិន


**DoD៖** `npm run lint` មិនមាន error (warning អនុញ្ញាត)។

---

## ជំហានទី ៣ — P2 (គុណភាពរយៈពេលវែង) ~៣ ថ្ងៃ

| #   | ការងារ                                                                                                | ហេតុផល                           | ស្ថានភាព |
| --- | ----------------------------------------------------------------------------------------------------- | -------------------------------- | -------- |
| 3.1 | បំបែក `channelService.js` (១,៣៦៤ LOC) → `channelState.js`, `videoPosting.js`, `channelRecovery.js` | ឯកសារធំបំផុត ហានិភ័យខ្ពស់ពេលកែ   | 🟡 state បានដក (១៣២៨ LOC នៅសល់) |
| 3.2 | បំបែក `ThumbnailsTab.jsx` (៨៥៤ LOC) → `VideoForm`, `VideoTable`, `VideoPreview`                       | ដូចគ្នា                          | ⬜ នៅសល់ |
| 3.3 | ប្តូរ status/role/planType ទៅ Prisma `enum`                                                           | ការពារ typo ដែល DB មិន catch     | ✅ |
| 3.4 | HMAC signature លើ webhook body (ប្រើ `req.rawBody` ដែលចាប់រួច)                                        | ការពារ replay និង spoof          | ✅ |
| 3.5 | ជំនួស `console.log` ១០៦ កន្លែង ដោយ `pino` logger រួម                                               | log មានរចនាសម្ព័ន្ធ និង level    | ✅ |
| 3.6 | Admin auth៖ បន្ថែម token revoke + ផ្លាស់ token ពី `localStorage` ទៅ httpOnly cookie                   | កាត់បន្ថយហានិភ័យ XSS             | ✅ |
| 3.7 | Healthcheck សម្រាប់ backend/frontend ក្នុង compose                                                    | restart ដឹងស្ថានភាពពិត           | ✅ |
| 3.8 | Backup script សម្រាប់ Postgres (`pg_dump` ប្រចាំថ្ងៃទៅ S3)                                            | គ្មានផែនការ recovery បច្ចុប្បន្ន | ✅ (+3.8b backup service) |

---

## លំដាប់ Commit ពិត (បានអនុវត្ត)

```
1.  chore(users,payment): WIP ban middleware + 1-day free trial   [8af12da]
2.  docs: project analysis + remediation plan                    [fb98d2e]
3.  test: isolate episodeService suite from the real DB          [80edcda]
4.  fix(compose): read DB credentials from env                   [P0-1.1  d4a0e08]
5.  fix(api): honor X-Forwarded-For behind reverse proxy         [P0-1.2  b38701c]
6.  fix(compose): pass all documented env vars to backend        [P0-1.3  55aa58a]
7.  fix(api): mask internal error messages in production         [P0-1.4  d05fac3]
8.  test: stabilize suite (concurrency=1 + cache reset)          [P1-2.1  09c0c9d]
9.  ci: add GitHub Actions workflow                              [P1-2.2  d2112c1]
10. chore(frontend): add test script                             [P1-2.3  e6f7236]
11. chore: add eslint config (backend + frontend)                [P1-2.4  fa9989b, c68ccd0]
12. fix(compose): healthchecks for backend + frontend            [P2-3.7  9e99399]
13. feat(ops): DB backup script (retention + S3)                 [P2-3.8  6d3af39]
14. feat(payment): optional HMAC webhook signature               [P2-3.4  15927ec]
15. feat(ops): scheduled pg_dump backup service                  [P2-3.8b 85aa8b9]
16. feat(db): enums for critical columns + amount precision      [P2-3.3  7f3836e]
17. fix(bot): do not await launch + report real bot status       [       26391b0]
18. feat(auth): httpOnly cookie + logout endpoint (backend)      [P2-3.6  212bfc1]
19. feat(auth): dashboard uses httpOnly cookie (frontend)        [P2-3.6  8430725]
20. fix(auth): omit Secure cookie flag on plain HTTP             [        eded5d1]
21. feat(logging): replace console.* with a shared pino logger   [P2-3.5  797a67b]
22. refactor(channels): extract shared channel state             [P2-3.1a 13235c1]
```

**នៅសល់ (មិនទាន់ commit)៖**

```
23. refactor(channels): split videoPosting / channelRecovery     [P2-3.1b]
24. refactor(frontend): split ThumbnailsTab into subcomponents   [P2-3.2]
```

---

## ហានិភ័យ និងការរមៀលត្រឡប់

| ហានិភ័យ                                                    | ការកាត់បន្ថយ                                                     | Rollback                                    |
| ---------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| ប្តូរ `POSTGRES_PASSWORD` ធ្វើឱ្យ backend ភ្ជាប់ DB មិនបាន | `ALTER USER` មុន រួច restart                                     | ត្រឡប់ `.env` ចាស់ + `docker compose up -d` |
| `trust proxy` ខុស → rate limit អាចរំលង                     | កំណត់ជា number (`1`) មិនមែន `true`                               | លុប env `TRUST_PROXY`                       |
| ការលាក់ error ធ្វើឱ្យ debug ពិបាក                          | បង្ហាញពេញលេញពេល `NODE_ENV !== production`; log នៅមាន `requestId` | revert commit                               |
| ការបំបែកឯកសារធំបំផ្លាញ import                              | ធ្វើមួយ module ម្តងៗ + test ក្រោយរាល់ជំហាន                       | revert commit តែមួយ                         |
| Cookie `Secure` លើ HTTP → login បរាជ័យស្ងាត់ៗ             | `isCookieSecure(req)` មើល `req.secure`; `COOKIE_SECURE` បង្ខំបាន   | `COOKIE_SECURE=false` ក្នុង `.env`          |
| Migration enum បរាជ័យពាក់កណ្ដាល                          | សាកល្បងលើ DB ច្បាប់ចម្លង + `migrate diff` មុន                     | transaction rollback (បានផ្ទៀងផ្ទាត់)       |
| Log ជា JSON ធ្វើឱ្យអាន `docker logs` ពិបាក                | `LOG_PRETTY=true` សម្រាប់ dev                                       | កំណត់ `LOG_LEVEL` ឬ transport ឡើងវិញ      |

---

## តារាងត្រួតពិនិត្យបញ្ចប់ (Definition of Done)

- [x] គ្មាន secret ក្នុង `docker-compose.yml`
- [x] `docker compose config` ឆ្លង និងបង្ហាញគ្រប់ env
- [x] `trust proxy` ដំណើរការ និងមាន test
- [x] `grep "error.message" backend/src/api/routes/` → ០
- [x] `npm test` ឆ្លង (១៩៥/១៩៥, concurrency=1)
- [x] Frontend `npm test` និង `npm run build` ឆ្លង
- [x] Lint backend + frontend ស្អាត
- [x] `docker compose` stack healthy និង `/api/health` ត្រឹមត្រូវ
- [x] `PROJECT_ANALYSIS.md` និង `FIX_PLAN.md` ត្រូវបានធ្វើបច្ចុប្បន្នភាព
- [x] ច្បាប់ចម្លងផែនការរក្សាទុកក្នុង `docs/`
- [ ] GitHub Actions ខៀវលើ PR (រង់ចាំ push ទៅ remote)
- [ ] 3.1b + 3.2 (ការបំបែកឯកសារដែលនៅសល់)

---

## ពេលវេលាប៉ាន់ស្មាន

| ដំណាក់កាល                            | ពេលវេលា       | ស្ថានភាព |
| ------------------------------------ | ------------- | -------- |
| ជំហាន ០ — ត្រៀម                      | ២០ នាទី       | ✅ |
| ជំហាន ១ — P0                         | ៣–៤ ម៉ោង      | ✅ |
| ជំហាន ២ — P1                         | ១ ថ្ងៃ        | ✅ |
| ជំហាន ៣ — P2                         | ២–៣ ថ្ងៃ      | 🟡 ៦.៥/៨ |
| **សរុបដល់ Production-ready (P0+P1)** | **~១.៥ ថ្ងៃ** | ✅ |

---

## ឯកសារយោង

- `PROJECT_ANALYSIS.md` — លទ្ធផលស្កេនដើម (៣ ធ្នូ ២០២៦)
- `docs/FIX_PLAN.md` — ច្បាប់ចម្លងផែនការនេះ (សម្រាប់អានក្នុងបរិបទ docs)

> **ចំណាំ៖** `FIX_PLAN.md` នៅ root ជាឯកសារធ្វើការ (working copy) — កែនៅទីនោះ។ `docs/FIX_PLAN.md` ជាការចម្លងយោង; ពេលធ្វើបច្ចុប្បន្នភាព ត្រូវ copy មកវិញដើម្បីកុំឱ្យឃ្លាតគ្នា។
