# របាយការណ៍វិភាគគម្រោង — Telegram Bot NIKA

> កាលបរិច្ឆេទស្កេន៖ ៣ ធ្នូ ២០២៦ · Branch៖ `master` · Node v22.22.2 · npm 10.9.7

---

## ១. សេចក្តីសង្ខេប (Executive Summary)

គម្រោងនេះជា **ប្រព័ន្ធលក់សមាជិកភាព (VIP Subscription) តាមរយៈ Telegram Bot** សម្រាប់ទីផ្សារខ្មែរ ដែលរួមមាន៖

- Bot លក់កញ្ចប់ MONTHLY / LIFETIME ដោយបង់ប្រាក់តាម **KHQR** (Gateway៖ lorndavid.online)
- គ្រប់គ្រង Channel ៥ ប្រភេទ (VIP, FREE, SERVICE, BACKUP, STORAGE) ដោយស្វ័យប្រវត្តិ
- ប្រព័ន្ធ **Episode (EP) Video** ដែលទាញវីដេអូពី Storage Channel រួចបង្ហោះជា Comment ក្នុង VIP/FREE Channel
- **Admin Dashboard** (React) សម្រាប់មើលស្ថិតិ, User, Payment, Channel, Thumbnail និង Recovery

គុណភាពកូដសមស្របនឹងគម្រោងផលិតកម្មខ្នាតតូច–មធ្យម៖ មាន test coverage ល្អ (១៨០ tests), មាន security hardening ច្រើនចំណុច, ប៉ុន្តែខ្វះ CI/CD, ខ្វះ lint/type-check និងមានចន្លោះប្រហោង configuration ក្នុង Docker។

**ពិន្ទុរួម៖ ៧.៥/១០** — ដំណើរការបានល្អ តែត្រូវកែចំណុច P0/P1 មួយចំនួនមុនពេល Scale។

---

## ២. Stack បច្ចេកវិទ្យា

| ស្រទាប់ | បច្ចេកវិទ្យា |
|---|---|
| Runtime | Node.js 22 (ESM, `"type": "module"`) |
| Bot Framework | Telegraf 4.16 |
| Web API | Express 5 + helmet + cors + express-rate-limit + pino-http |
| ORM / DB | Prisma 6.4 + PostgreSQL 16 (alpine) |
| Background Jobs | pg-boss 12 (ប្រើ Postgres ដូចគ្នា — គ្មាន Redis) |
| រូបភាព | @resvg/resvg-js (បង្កើត KHQR card ជា SVG/PNG) |
| Frontend | React 19 + Vite 6 + lucide-react (គ្មាន Router, គ្មាន state library) |
| Deploy | Docker Compose ៣ services (postgres, backend, frontend/nginx) |
| Tests | `node:test` built-in (គ្មាន Jest/Vitest) |

---

## ៣. ទំហំ និងរចនាសម្ព័ន្ធ

```
backend/src        7,369 LOC / 38 files
frontend/src       4,269 LOC / 17 files
tests (backend)    ~5,660 LOC / 24 files
tests (frontend)   ~193 LOC / 1 file
Prisma migrations  6 migrations
```

**ឯកសារធំបំផុត (ហានិភ័យថែទាំ)៖**

| ឯកសារ | LOC |
|---|---|
| `backend/src/services/channelService.js` | 1,364 |
| `frontend/src/components/ThumbnailsTab.jsx` | 854 |
| `backend/src/services/paymentService.js` | 820 |
| `backend/src/services/episodeService.js` | 798 |
| `frontend/src/App.jsx` | 560 |
| `backend/src/api/routes/channels.js` | 392 |

---

## ៤. ស្ថាបត្យកម្ម និងលំហូរដំណើរការ

### ៤.១ Entry Point (`src/index.js`)
Monolith តែមួយដំណើរការទាំង Bot និង REST API ក្នុង process តែមួយ៖

1. ភ្ជាប់ DB → seed channels → load channels → health check
2. ចាប់ផ្ដើម pg-boss job queue
3. ចាប់ផ្ដើម Express API (port 5000)
4. Timers ៥ ប្រភេទ៖
   - Channel health check — រៀងរាល់ ៥ នាទី
   - Payment cleanup (PENDING→FAILED) — រៀងរាល់ ១ នាទី
   - Subscription expiry (ACTIVE→EXPIRED) — រៀងរាល់ ១ ម៉ោង
   - Free trial expiry — រៀងរាល់ ៥ នាទី
   - Renewal reminder cron — រៀងរាល់ថ្ងៃ ម៉ោង ៩:០០
5. `bot.launch()`
6. Graceful shutdown (SIGINT/SIGTERM)

### ៤.២ លំហូរបង់ប្រាក់
```
User /payment → createPaymentInvoice()
   → ពិនិត្យ PENDING ចាស់ + cooldown 30s
   → ហៅ Gateway /api/v1/khqr/generate
   → បង្កើត KHQR card image (resvg) → ផ្ញើទៅ User
User បង់ប្រាក់ → Gateway → POST /api/payment/webhook
   → ពិនិត្យ x-webhook-secret (timing-safe, fail-closed 503)
   → ពិនិត្យចំនួនទឹកប្រាក់ (tolerance 0.009)
   → activateSubscription() (idempotent)
   → បង្កើត one-time invite link → ផ្ញើទៅ User
   → ផ្ញើ Receipt ទៅ SERVICE_CHANNEL
```

### ៤.៣ លំហូរ Episode Video
```
Admin បង្ហោះវីដេអូចូល STORAGE Channel
   → saveStorageMediaFromChannelPost() រក្សាទុក file_id
Admin ឆ្លើយតប (reply) ជា Comment ក្នុង Storage Discussion
   → ingestEpisodeFromStorageComment() បង្កើត VideoEpisode
   → syncEpisodesForVideo() → postPendingEpisodesToDiscussion()
   → បង្ហោះ EP ជា Comment ក្រោម Post ក្នុង VIP/FREE Channel
   → FREE Channel កំណត់ត្រឹម EP 1–2 (ដើម្បីលក់ VIP)
```
មាន **mirror STORAGE ↔ BACKUP** និង **self-heal** (verify & repost ពេល post ត្រូវលុប)។

---

## ៥. លទ្ធផលរត់ Test

```
tests 180 · suites 40 · pass 178 · fail 2 · duration ~28s
```

**⚠️ បញ្ហា៖ Test មិន Stable (Flaky)**
រត់ ២ ដងបាន failure ខុសគ្នា៖
- ដងទី១៖ `webhookSecurity.test.js` — `Unable to deserialize cloned data` (បញ្ហា IPC របស់ `node:test` លើ Node 22)
- ដងទី២៖ `episodeService.test.js` — suite `Video Episodes & Storage Channel`

**មូលហេតុប្រហែល៖** state រួមក្នុង module-level (cache ក្នុង `channelService`, `qrCooldownByUser` Map) និង test រត់ស្របគ្នា (concurrency) ដោយគ្មាន isolation។

**ចំណុចខ្វះ៖** `frontend-admin-dashboard/tests/dashboardHelpers.test.js` មានស្រាប់ ប៉ុន្តែ `package.json` គ្មាន script `test` → test នេះ **មិនដែលរត់**។

---

## ៦. ចំណុចខ្លាំង (អ្វីដែលធ្វើបានល្អ)

1. **Security គ្រឹះរឹងមាំ** — helmet, CORS whitelist តាម env, rate limit ២ កម្រិត (API 300/min, login 5/15min រាប់តែ failure), fail-closed webhook។
2. **Timing-safe comparison** សម្រាប់ password, webhook secret និង token signature។
3. **Idempotency** ក្នុង payment activation (webhook ស្ទួនមិនផ្ញើ invite ម្ដងទៀត) — សំខាន់ណាស់សម្រាប់ gateway។
4. **Decimal សម្រាប់ចំនួនទឹកប្រាក់** (មិនប្រើ Float) + មាន test `moneyDecimal.test.js`។
5. **Request ID + structured logging** (pino) និង redact header សម្ងាត់។
6. **Graceful shutdown** និង health endpoint ពិនិត្យ DB/Bot/Queue។
7. **Prisma Migrate** ជំនួស `db push` — មានប្រវត្តិ schema។
8. **Test coverage ធំ** — ១៨០ tests គ្រប payment lifecycle, webhook security, rate limit, episode, channel pagination។
9. **ឯកសារខ្មែរល្អ** — README, SPEC, PROJECT_PLAN, FIX_SPEC សរសេរជាភាសាខ្មែរ ងាយយល់។
10. **`.env` មិនត្រូវ track ក្នុង git** (បានផ្ទៀងផ្ទាត់ `git ls-files`) និងមាន `.dockerignore`។

---

## ៧. ចំណុចត្រូវកែ (តាមអាទិភាព)

### 🔴 P0 — ត្រូវកែមុន Deploy Production

**១. Docker Compose មិន Pass Env មួយចំនួន → Feature ស្ងាត់ៗ**
អថេរខាងក្រោមមានប្រើក្នុងកូដ និង `.env.example` ប៉ុន្តែ **គ្មានក្នុង `docker-compose.yml`**៖

| Env | ផលប៉ះពាល់ |
|---|---|
| `PAYMENT_FAILED_RETENTION_DAYS` | Payment FAILED មិនត្រូវលុបតាមកំណត់ |
| `S3_*` (៦ តម្លៃ) | Thumbnail ត្រូវរក្សាជា Base64 ក្នុង DB → DB ឡើងធំ |
| `FREE_AD_FOOTER_ENABLED` | Footer ផ្សាយពាណិជ្ជកម្ម Free user បិទ |
| `SUBSCRIPTION_REMINDER_DAYS` | ប្រើ default ៣ ថ្ងៃជំនួសតម្លៃកំណត់ |
| `AUTO_DELETE_SERVICE_MESSAGES` | Group moderation ប្រើ default |
| `LOG_LEVEL` / `NODE_ENV` | Log level និង production mode មិនត្រូវកំណត់ពី `.env` |
| `PAYMENT_QR_COOLDOWN_MS` | Cooldown QR ប្រើ default 30s |

**២. Database Credential Hardcode ក្នុង `docker-compose.yml`**
`POSTGRES_PASSWORD: postgrespassword` និង `DATABASE_URL` សរសេរត្រង់ៗ។ មិនអាចប្តូរតាម env បានទេ → ហានិភ័យខ្ពស់លើ AWS។ ត្រូវប្តូរទៅ `${POSTGRES_PASSWORD}` និងបង្កើត `DATABASE_URL` ពីអថេរ។

**៣. Rate Limit មិនដំណើរការត្រឹមត្រូវក្រោយ Reverse Proxy**
គ្មាន `app.set('trust proxy', 1)` → នៅ AWS/ALB ឬ Nginx គ្រប់ client មាន IP តែមួយ (របស់ proxy) → rate limit រាប់រួមគ្នា ធ្វើឱ្យ user ពិតប្រាកដជួប 429 ទាំងអស់គ្នា។

**៤. Route ខ្លះលេច `error.message` ក្នុង Response**
`payment.js` (lines 95, 125, 201) និង `users.js` ផ្ញើ `error.message` ត្រង់ៗ ដោយឆ្លងកាត់ central handler ដែល mask ក្នុង production → អាចលេចឈ្មោះ table, query, ឬ path ខាងក្នុង។

### 🟠 P1 — គួរកែក្នុង Sprint បន្ទាប់

**៥. គ្មាន CI/CD** — គ្មាន `.github/workflows`។ Test មិនរត់ស្វ័យប្រវត្តិ មុន merge។
**៦. គ្មាន Linter/Formatter/Type-check** — គ្មាន ESLint, Prettier, គ្មាន TypeScript ឬ `// @ts-check`។
**៧. គ្មាន Input Validation Layer** — គ្មាន zod/joi; parse ដោយដៃ (`Number()`, `String()`), ងាយឆ្លងកាត់ type ខុស។
**៨. Test Flaky** — ត្រូវដាក់ `--test-concurrency=1` ឬ isolate module state (ជាពិសេស cache ក្នុង `channelService`).
**៩. Frontend គ្មាន Test Script** — បន្ថែម `"test": "node --test"` ឬ Vitest។
**១០. ឯកសារធំពេក** — `channelService.js` (1,364) និង `ThumbnailsTab.jsx` (854) គួរបំបែកជា module តាម domain (channel lifecycle / video posting / recovery)។
**១១. Status ជា String មិនមែន Prisma Enum** — `status`, `role`, `planType` ងាយមាន typo ដែលមិនត្រូវ caught ដោយ DB។
**១២. Webhook គ្មាន HMAC Signature** — `rawBody` ត្រូវចាប់រួចហើយ ប៉ុន្តែគ្មានការផ្ទៀងផ្ទាត់ signature លើ body។ បច្ចុប្បន្នពឹងលើ secret header តែមួយ។

### 🟡 P2 — ការកែលម្អ

**១៣.** `console.log` ៣២ កន្លែងលាយជាមួយ pino — គួរប្រើ logger តែមួយ។
**១៤.** Admin auth មានតែ username/password តែមួយ, token ក្នុង `localStorage` (រងហានិភ័យ XSS), គ្មាន revoke/refresh/2FA។
**១៥.** `docker-compose` គ្មាន healthcheck សម្រាប់ backend/frontend (មានតែ postgres) → restart policy មិនដឹងស្ថានភាពពិត។
**១៦.** គ្មាន DB backup strategy (មានតែ volume) និងគ្មានផែនការ rollback migration។
**១៧.** ឈ្មោះ column `create_at` / `update_at` ក្នុង `video_thumbnail` ខុសពីទូទៅ (`created_at`) — គួរកែពេលមាន migration ថ្មី។
**១៨.** `ADMIN_TOKEN_SECRET` បើអត់ → random ក្នុង memory → token ទាំងអស់ផុតសុពលភាពពេល restart (មានឯកសារ តែគួរបដិសេធ start ក្នុង production)។

---

## ៨. ស្ថានភាព Git (ការងារមិនទាន់ Commit)

```
 M backend/src/handlers/commands/payment.js      (+34)
 M backend/src/handlers/commands/start.js        (+82)
 M backend/src/handlers/commands/support.js      (+36)
 M backend/src/index.js                          (+19)
 M backend/src/services/channelService.js        (+16)
 M backend/src/services/paymentService.js       (+264)
 M backend/tests/start.test.js                    (+5)
 M frontend/src/components/UsersTable.jsx        (+22)
?? backend/src/middlewares/bannedUser.js         (ថ្មី)
?? backend/tests/freeTrial.test.js               (ថ្មី)
```

**ការងារកំពុងធ្វើ៖** ប្រព័ន្ធ **Ban User** (middleware ថ្មី + UI filter) និង **Free Trial**។
→ គួរ commit ជា ២ commit ដាច់គ្នា (ban / free-trial) ដើម្បីងាយ revert។

---

## ៩. ផែនការកែណែនាំ (Roadmap)

| លំដាប់ | ការងារ | ពេលវេលា |
|---|---|---|
| ១ | បន្ថែម env ទាំង ៨ ចូល `docker-compose.yml` + ប្តូរ DB password ទៅ env | ៣០ នាទី |
| ២ | `app.set('trust proxy', 1)` ពេល production | ១០ នាទី |
| ៣ | លុប `error.message` ចេញពី route response (ប្រើ central handler) | ១ ម៉ោង |
| ៤ | បន្ថែម GitHub Actions (install → prisma generate → test → build) | ២ ម៉ោង |
| ៥ | ដោះ flaky test (serialize tests ឬ reset cache ក្នុង `beforeEach`) | ២ ម៉ោង |
| ៦ | បន្ថែម `npm test` និង ESLint សម្រាប់ frontend | ១ ម៉ោង |
| ៧ | បំបែក `channelService.js` ជា ៣ modules | ១ ថ្ងៃ |
| ៨ | បន្ថែម zod validation លើ API routes | ១ ថ្ងៃ |
| ៩ | HMAC signature សម្រាប់ webhook (ស្រេចចិត្តតាម Gateway) | ២ ម៉ោង |

---

## ១០. សេចក្តីសន្និដ្ឋាន

គម្រោងនេះ **គឺជាផលិតផលពិតប្រាកដដែលដំណើរការ** មិនមែន prototype៖ មាន payment lifecycle ពេញលេញ, channel failover, episode pipeline ស្មុគស្មាញ និង test suite ធំ។ ចំណុចខ្សោយសំខាន់មិនមែនជា logic ទេ ប៉ុន្តែជា **ដំណើរការ deployment** (env មិនគ្រប់, secret hardcode, គ្មាន CI) និង **ការថែទាំ** (ឯកសារធំ, គ្មាន lint/type)។

បើកែ P0 ទាំង ៤ ចំណុច និងបន្ថែម CI គម្រោងនេះអាចដំណើរការលើ AWS ដោយទុកចិត្តបាន។
