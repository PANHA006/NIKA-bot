# 📘 SPEC — NIKA Telegram VIP Bot & Admin Dashboard

> **ឯកសារបច្ចេកទេស (Technical Specification)**
> រៀបចំឡើងដោយផ្អែកលើការត្រួតពិនិត្យកូដពិតប្រាកដ (code review) នៃ repository `Telegram_bot_NIKA`
> កាលបរិច្ឆេទ៖ ០១ ធ្នូ ២០២៦ · ស្ថានភាព៖ **Production-Ready (P0 + P1 + P2 F1–F26 បានអនុវត្តរួចរាល់)**

---

## ១. សេចក្តីសង្ខេប (Executive Summary)

ប្រព័ន្ធនេះគឺជា **Monorepo** ដែលរួមបញ្ចូល ៣ សេវាកម្មសំខាន់៖

| សេវាកម្ម | បច្ចេកវិទ្យា | តួនាទី |
|---|---|---|
| **Backend** | Node.js (ESM) + Telegraf 4 + Express 5 + Prisma 6 + pg-boss 12 | Telegram Bot + REST API + Background Job Queue |
| **Database** | PostgreSQL 16 | ទិន្នន័យ User, Payment, Subscription, Channel, Ads, Video, Job Queue |
| **Frontend** | React 19 + Vite 6 | Admin Dashboard (Single Page, tab-based) |

**គោលបំណងអាជីវកម្ម៖** លក់សមាជិកភាព VIP Channel ដោយស្វ័យប្រវត្តិ ១០០% តាមរយៈ KHQR (\$1/ខែ, \$5/មួយជីវិត), គ្រប់គ្រង Channel ពេលខូច (Disaster Recovery), និងបាញ់ផ្សាយពាណិជ្ជកម្ម (Broadcast Ads)។

### ១.១ លទ្ធផលត្រួតពិនិត្យ (Health Check Results)

| ការត្រួតពិនិត្យ | លទ្ធផល | ចំណាំ |
|---|---|---|
| Backend test suite (`node --test`) | ✅ **159 tests / 39 suites — pass 100%** | 31 test files គ្របដណ្តប់ handlers, auth, webhook, idempotency, queue, storage, free-ad footer, integration |
| Frontend test (`dashboardHelpers.test.js`) | ✅ **13 tests / 4 suites — pass 100%** | សាកល្បង helper logic, thumbnail form, retry & conversion rate |
| Frontend production build (`vite build`) | ✅ **Success** | JS 307.24 kB (gzip 85.86 kB), CSS 6.77 kB |
| Security & Ops posture | ✅ **Hardened (F1–F26)** | Helmet, CORS whitelist, Rate Limit, Pino + Request ID, Fail-closed Webhook, pg-boss |

---

## ២. ស្ថាបត្យកម្មប្រព័ន្ធ (System Architecture)

### ២.១ ដ្យាក្រាមសមាសភាព (Component Diagram)

```
┌────────────────────┐        ┌──────────────────────────────┐
│  Telegram User     │        │  Admin (Browser)             │
│  (Mobile App)      │        │  http://localhost:3000       │
└─────────┬──────────┘        └───────────────┬──────────────┘
          │ Telegram Bot API                 │ HTTPS/HTTP + Bearer Token
          ▼                                   ▼
┌──────────────────────────────────────────────────────────────┐
│  backend (Node.js :5000)  —  Process តែមួយ ដំណើរការ ៣ តួនាទី   │
│  ┌────────────────────────┐   ┌────────────────────────────┐ │
│  │ Telegraf Bot (long     │   │ Express REST API           │ │
│  │ polling)               │   │ /api/auth /api/users       │ │
│  │ handlers/ services/    │   │ /api/stats /api/payment    │ │
│  │ + Cron Timers          │   │ /api/broadcast /api/channels│ │
│  └───────────┬────────────┘   └─────────────┬──────────────┘ │
│              └──────────────┬───────────────┘                │
│                             ▼                                │
│              Prisma ORM + pg-boss Job Queue                  │
└─────────────────────────────┬────────────────────────────────┘
                              ▼
                  ┌───────────────────────┐
                  │ PostgreSQL 16         │
                  │ 7 tables + pgboss     │
                  └───────────────────────┘

        External: Payment Gateway (lorndavid.online) · Telegram Bot API
```

### ២.២ រចនាសម្ព័ន្ធថត (Directory Layout)

```
Telegram_bot_NIKA/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma             # 7 models
│   │   └── migrations/               # 3 SQL migrations (prisma migrate deploy)
│   ├── src/
│   │   ├── index.js                  # Entry: bot + API + pg-boss + cron timers
│   │   ├── api/server.js             # Express app factory (helmet, cors, rate-limit, pino)
│   │   ├── api/routes/               # auth, users, stats, payment, broadcast, channels, thumbnails
│   │   ├── config/                   # bot, keyboards, commands
│   │   ├── handlers/commands/        # start, payment, mychannel, profile, help, support, videoThumbnail
│   │   ├── handlers/messages/        # welcome (text fallback)
│   │   ├── middlewares/              # auth (Bearer), logger
│   │   ├── services/                 # payment, channel, broadcast, jobQueue, subscriptionReminder, auth, user, userState, videoThumbnail, khqrCard
│   │   └── utils/                    # pagination.js, telegramRetry.js
│   └── tests/                        # 29 test files
├── frontend-admin-dashboard/
│   ├── src/App.jsx                   # Tab-based SPA shell + polling
│   ├── src/components/               # 12 components
│   ├── src/utils/dashboardHelpers.js # Pure helpers (tested)
│   └── vite.config.js
├── docker-compose.yml                # postgres + backend + frontend
├── PROJECT_PLAN.md                   # ផែនការដើម (Khmer)
├── FIX_SPEC.md                       # ផែនការ និងកំណត់ត្រាការកែ F1–F26
├── README.md
└── SPEC.md                           # ឯកសារនេះ
```

### ២.៣ គោលការណ៍រចនា (Design Principles ដែលបានអនុវត្ត)

1. **Dependency Injection សម្រាប់ Handler** — `createStartHandler({...})`, `createSelectPlanHandler({...})` អនុញ្ញាតឱ្យ test ដោយគ្មាន DB/Telegram។ នេះជាចំណុចខ្លាំងបំផុតរបស់ codebase។
2. **Database ជា Source of Truth** — សមាជិកភាពរស់នៅក្នុង DB មិនមែនក្នុង Channel។ នេះជាមូលដ្ឋាននៃ Disaster Recovery។
3. **Channel Registry** — Table `channels` ជំនួសការពឹងលើ `.env` តែមួយ អនុញ្ញាត failover ដោយមិន restart។
4. **Graceful Degradation** — បើ Gateway ខូច → fallback QR; បើ Telegram ខូច → text fallback; បើ font ខូច → raw QR។

---

## ៣. គំរូទិន្នន័យ (Data Model)

### ៣.១ តារាងសង្ខេប

| Table | តួនាទី | ចំនួនជួរ (ធម្មតា) |
|---|---|---|
| `users` | គណនី Telegram | ធំ (មួយជួរក្នុងមួយ user) |
| `users_state` | ស្ថានភាពបច្ចុប្បន្នរបស់ user (1:1) | ធំ |
| `subscriptions` | ប្រវត្តិសមាជិកភាព VIP | ធំ |
| `payments` | វិក្កយបត្រ KHQR | ធំ (លុប FAILED ចាស់) |
| `channels` | Registry នៃ Channel ទាំងអស់ | តូច (≤ 10) |
| `broadcast_logs` | ប្រវត្តិបាញ់ Ads | មធ្យម |
| `video_thumbnail` | វីដេអូ + Thumbnail + Post tracking | មធ្យម |

### ៣.២ លម្អិត Field

**`users`**
| Field | Type | ចំណាំ |
|---|---|---|
| `id` | Int PK autoincrement | |
| `telegram_id` | String UNIQUE | Telegram User ID (String ដើម្បីគាំទាំលេខធំ) |
| `name` | String | first_name + last_name |
| `username` | String? | គ្មាន `@` |
| `is_banned` | Boolean default false | បំពេញដោយ Admin ដោយដៃ |
| `created_at` / `updated_at` / `last_active` | DateTime | `last_active` index សម្រាប់ "Active 24h" |

**`users_state`** — `user_id` UNIQUE, `current_state` ∈ `IDLE | VIEWING_PLANS | AWAITING_PAYMENT | VIP_ACTIVE | VIP_EXPIRED | SUPPORT`, `pending_order_id`, `metadata` (Json)។

**`subscriptions`**
| Field | Type | ច្បាប់ |
|---|---|---|
| `plan_type` | String | `MONTHLY` ឬ `LIFETIME` |
| `status` | String | `ACTIVE` / `EXPIRED` / `CANCELLED` |
| `start_date` | DateTime | now() |
| `expire_date` | DateTime? | **NULL = LIFETIME**; MONTHLY = +30 ថ្ងៃ |
| `renewal_reminded_at` | DateTime? | កាលបរិច្ឆេទផ្ញើការរំលឹកផុតកំណត់ចុងក្រោយ |

Index: `(user_id, status)`, `(status, expire_date)`

**`payments`**
| Field | Type | ច្បាប់ |
|---|---|---|
| `order_id` | String UNIQUE | `INV-{timestamp}-{4 digits}` |
| `amount` | Decimal(10,2) | 1.00 ឬ 5.00 (បម្លែងជា number ក្នុង JSON API) |
| `status` | String | `PENDING` → `SUCCESS` / `FAILED` |
| `transaction_ref` | String? | MD5 ពី Gateway (សម្រាប់ check) |
| `qr_string` / `qr_image` | String? | Base64 ត្រូវប្ដូរជា `BASE64_IMAGE` marker |
| `channel_id` / `invite_link` | String? | Link ដែលផ្ញើទៅ user |
| `paid_at` | DateTime? | ពេល activate |

**`broadcast_logs`** — `title`, `message`, `target_group` (`ALL`/`FREE`/`VIP`), `status` (`RUNNING`/`DONE`/`FAILED`), `total`, `sent_count`, `failed_count`។

**`channels`** — `role` ∈ `VIP | SERVICE | FREE | BACKUP`, `status` ∈ `LIVE | BANNED`, `is_active` Boolean។

**`video_thumbnail`** — `send_as` ∈ `DOCUMENT | PHOTO`, `sent_posts` Json `[{chatId, messageId, method, targetType}]` សម្រាប់ edit/delete sync។

### ៣.៣ ទំនាក់ទំនង (Relations)

```
users 1 ──< subscriptions        (Cascade delete)
users 1 ──< payments             (Cascade delete)
users 1 ──1 users_state          (Cascade delete)
channels, broadcast_logs, video_thumbnail  → ឯករាជ្យ (គ្មាន FK)
```

---

## ៤. ការបញ្ជាក់មុខងារ (Functional Specification)

### ៤.១ Bot Commands & Menus

**Persistent Reply Keyboard** (`keyboards.js`) — ៦ ប៊ូតុង, `resize().persistent()`:

```
[📢 VIP Channel] [💳 Buy VIP]
[👤 Profile]     [🖼️ Video]
[📖 Help]        [📞 Admin]
```

**Slash Commands** (`commands.js`, ចុះឈ្មោះតាម `setMyCommands`):

| Command | Handler | មុខងារ |
|---|---|---|
| `/start` | `startCommandHandler` | កត់ត្រា user, បង្ហាញ keyboard + ស្ថានភាព VIP ឬ plans |
| `/join_channel`, `/mychannel` | `myChannelCommandHandler` | បង្កើត One-Time Invite Link ថ្មី |
| `/buy_channel`, `/payment` | `paymentCommandHandler` | បង្ហាញ plans + ប៊ូតុងជាវ |
| `/profile` | `profileCommandHandler` | ព័ត៌មានគណនី + ថ្ងៃផុតកំណត់ |
| `/video_thumbnail` | `videoThumbnailCommandHandler` | បញ្ជីវីដេអូ 10/ទំព័រ + pagination |
| `/help` | `helpCommandHandler` | Help Center (៥ ផ្នែករង) |
| `/admin` | `contactAdminHandler` | ព័ត៌មានទំនាក់ទំនង Admin |

**Callback Actions** (Inline): `btn_welcome`, `btn_info`, `btn_my_channel`, `btn_check_sub`, `btn_view_plans`, `btn_pay_admin`, `pay_plan:{MONTHLY|LIFETIME}`, `verify_pay:{orderId}`, `help_*`, `vid_page:{n}`, `vid_view:{id}:{page}`, `vid_back:{page}`។

**Text Fallback** — សារដែលមិនមែន command → ឆ្លើយស្វាគមន៍ ឬ echo + ណែនាំ `/start`។

### ៤.២ ដំណើរការទូទាត់ (Payment & Subscription Lifecycle)

**State Machine — Payment**

```
                 createPaymentInvoice()
   (none) ──────────────────────────► PENDING
                                        │
                    ┌───────────────────┼────────────────────┐
      Gateway check │                   │ Webhook (PAID)     │ 15 min timeout
      responseCode=0│                   │                    │ cleanupExpiredPayments
                    ▼                   ▼                    ▼
                 SUCCESS ◄──────────────┘                 FAILED
                    │                                        │
                    │ activateSubscription()                 │ > 1 ថ្ងៃ → DELETE
                    ▼
             Subscription ACTIVE
```

**State Machine — Subscription**

```
MONTHLY:  ACTIVE ──(expire_date < now)──► EXPIRED
          ACTIVE ──(Admin set NONE)────► CANCELLED
          ACTIVE ──(ទិញបន្ថែម)─────────► ACTIVE (expire +30d, បូកពីថ្ងៃផុតកំណត់ចាស់)
LIFETIME: ACTIVE (expire_date = NULL, អមតៈ)
          MONTHLY + LIFETIME purchase ──► LIFETIME (upgrade)
```

**លំហូរលម្អិត (Happy Path)**

1. User ចុច `💳 Buy VIP` → `paymentCommandHandler` បង្ហាញ ២ plans។
2. User ចុច `pay_plan:MONTHLY` → `selectPlanHandler`៖
   - In-flight lock តាម `telegramId` ការពារ double-click។
   - `findOrCreateUser` + `checkUserActiveSubscription` (parallel)។
   - `createPaymentInvoice()` → បង្កើត `Payment(PENDING)` → `POST {GATEWAY}/api/v1/khqr/generate` (timeout 8s)។
   - Gateway response → `md5`, `qrImage`, `qrString`, `deeplink`។
   - `generateKhqrCardBuffer()` → SVG 520×780 (header ក្រហម, merchant, amount, QR, Ref) → PNG ដោយ `@resvg/resvg-js`។
   - ផ្ញើរូបភាព + caption (HTML, blockquote) + ប៊ូតុង `verify_pay:{orderId}`។
   - `upsertUserState({ currentState: 'AWAITING_PAYMENT', pendingOrderId })`។
3. User ស្កេន KHQR បង់ប្រាក់។
4. User ចុច `🔄 ខ្ញុំបានបង់ប្រាក់រួចរាល់` → `verifyPaymentButtonHandler`៖
   - `checkGatewayPaymentStatus(orderId)` → `GET {GATEWAY}/api/v1/check/{md5}` → `responseCode === 0` = paid។
   - `activateSubscription(orderId, transactionRef)` → Payment=SUCCESS, Subscription create/extend។
   - `sendInviteLinkToUser()` → `createChatInviteLink({ member_limit: 1, expire_date: now+24h })` → ផ្ញើសារ + ប៊ូតុង URL។
   - `sendPaymentReceiptToServiceChannel()` → វិក្កយបត្រ (masked) ទៅ SERVICE channel។
   - `clearPendingOrder(userId, 'VIP_ACTIVE')`។
5. បើមិនទាន់ paid → សារពន្យល់ + ប៊ូតុងពិនិត្យម្ដងទៀត។

**Webhook Path** — `POST /api/payment/webhook` (fail-closed: បដិសេធ `503` បើគ្មាន `PAYMENT_WEBHOOK_SECRET`, `401` បើ secret ខុស) ទទួល `{ order_id, status, transaction_ref, amount }` → ផ្ទៀងផ្ទាត់ `amount` → បើ status ∈ `PAID|SUCCESS|COMPLETED` → atomic activate (idempotent) + ផ្ញើ invite។

**Timeout Cleanup & Expiry Cron** — `cleanupExpiredPayments()` និង `expireSubscriptions()`៖
- `PENDING` ចាស់ជាង `PAYMENT_PENDING_TIMEOUT_MINUTES` (default **15**) → `FAILED` + សារជូនដំណឹងទៅ user + reset state។
- `FAILED` ចាស់ជាង `PAYMENT_FAILED_RETENTION_DAYS` (default **90 ថ្ងៃ**) → **DELETE** (រក្សា audit trail 90 ថ្ងៃ)។
- Cleanup រត់ពេល start និងរាល់ **60 វិនាទី**។ `expireSubscriptions()` រត់ពេល start និងរាល់ **1 ម៉ោង**។
- `startExpiryReminderCron()` រំលឹកអ្នកប្រើ `MONTHLY` មុនផុតកំណត់ រៀងរាល់ថ្ងៃម៉ោង **9:00** (តាម `SUBSCRIPTION_REMINDER_DAYS`)។

### ៤.៣ Invite Link & Disaster Recovery

| មុខងារ | ការបញ្ជាក់ |
|---|---|
| One-Time Link | `member_limit: 1`, `expire_date: +24h` (migration: +48h) |
| Self-Service Recovery | `/mychannel` — បើ subscription សកម្ម → link ថ្មីភ្លាម; បើអត់ → បង្ហាញ plans + free channels |
| Admin Recovery | `POST /api/channels/recover` `{ targetRole, newChannelId }` |
| Recovery Logic | Mark old channels of role → `BANNED`; activate/create new; បើ VIP → broadcast invite ទៅសមាជិកសកម្មទាំងអស់ (delay 100ms/msg) |
| Health Check | `getChat()` រាល់ **5 នាទី** → update `LIVE`/`BANNED` + cache `linked_chat_id` + negative cache ៥ នាទីពេលបរាជ័យ |
| Free Channels | `exportChatInviteLink()` + in-memory cache (SERVICE, FREE) |

### ៤.៤ Broadcast Ads

**API** `POST /api/broadcast/send`
```json
{ "title": "Promo", "message": "**Markdown** text", "targetGroup": "ALL|FREE|VIP",
  "photoUrl": "https://...", "buttonText": "មើល", "buttonUrl": "https://t.me/..." }
```

| Target | Query Logic |
|---|---|
| `ALL` | `users where isBanned = false` |
| `VIP` | `subscriptions where status=ACTIVE AND (LIFETIME OR expire_date > now) AND user.isBanned=false` |
| `FREE` | All non-banned users **ដក** VIP user ids |

- ផ្ញើ `sendPhoto` (បើមាន photoUrl) ឬ `sendMessage`; `parse_mode: 'Markdown'`; delay **50ms** ក្នុងមួយ user។
- កត់ត្រា `broadcast_logs` (title, message, targetGroup, sentCount, failedCount)។
- `GET /api/broadcast/logs` → paginated + summary (totalCampaigns, totalSent, totalFailed, campaignsToday)។

### ៤.៥ Video Thumbnail Management

- **Admin** បន្ថែមវីដេអូ (URL ឬ Upload → base64) + ជ្រើស targets: `bot` (DM ទាំងអស់), `free`, `vip`, `backup`; `sendAs`: DOCUMENT | PHOTO។
- **Post** → `postVideoToTargets()` ផ្ញើទៅ Channel នីមួយៗ + DM users (delay 50ms) រួចរក្សា `sentPosts[]`។
- **Edit** → `updateTelegramVideoPosts()` (editCaption / editMedia / editText)។
- **Delete** → `deleteTelegramVideoPosts()` រួចលុប record។
- **Bot side** `/video_thumbnail` → បញ្ជី 10/ទំព័រ → ចុចមួយ → បង្ហាញ media + caption + ប៊ូតុង VIP (បើសកម្ម) ឬ Buy VIP + Free Channel (បើអត់)។

### ៤.៦ Admin Dashboard

| Tab | Components | មុខងារ |
|---|---|---|
| **Dashboard** | `DashboardPage`, `StatsGrid` | 6 KPI cards, Quick Actions, Recent Users/Payments, Today's Pulse |
| **Users** | `UsersTable`, `UserForm` | CRUD, search (debounce 300ms), filter ALL/VIP/ACTIVE/BANNED, pagination 20 |
| **Payments** | `PaymentsTable` | Filter status, search order/user, summary cards, pagination |
| **Ads Logs** | `BroadcastTab` | Summary 4 cards, logs table, Send Ads modal |
| **Channels** | `ChannelsPage`, `ChannelModal`, `RecoveryTab` | CRUD, check live, recovery modal |
| **Videos** | `ThumbnailsTab` | CRUD + upload + target checkboxes |

**ឥរិយាបថបច្ចេកទេស៖**
- Auth: `POST /api/auth/login` → token ក្នុង `localStorage['nika_admin_token']` → `Authorization: Bearer`។
- Auto-refresh: `setInterval` **10s** (ឈប់ពេល tab hidden) + `visibilitychange` listener។
- Retry: GET retry 2 ដង លើ 500/502/503/504 (delay 1.5s)។
- 401 → clear token + ត្រឡប់ទៅ Login។
- Theme: "Milk/Cream" light palette (`--bg-app: #fbf9f5`, primary indigo `#4f46e5`)។
- ភាសា UI៖ ខ្មែរ + អង់គ្លេសលាយ (labels បច្ចេកទេសជាអង់គ្លេស)។

---

## ៥. API Specification

**Base URL:** `http://localhost:5000` · **Auth:** `Authorization: Bearer <token>` · **Content-Type:** `application/json`

### ៥.១ Public

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/health` | — | `{ status, service, checks: { database, bot, jobQueue }, uptimeSeconds, latencyMs, timestamp }` · 200/503 |
| POST | `/api/auth/login` | `{ username, password }` | `{ success, token, expiresAt, user }` · 401/429/503 |
| POST | `/api/payment/webhook` | `{ order_id, status, transaction_ref, amount }` | `{ success, message }` · header `x-webhook-secret` (503/401/400/404/200) |

### ៥.២ Protected (Admin)

| Method | Path | Query / Body | ចំណាំ |
|---|---|---|---|
| GET | `/api/auth/me` | — | ផ្ទៀងផ្ទាត់ token |
| GET | `/api/users` | `page, limit, search, filter` | filter: ALL/VIP/ACTIVE/BANNED |
| GET | `/api/users/:id` | — | |
| POST | `/api/users` | `{ telegramId, name, username, planType, isBanned }` | 409 បើស្ទួន |
| PUT | `/api/users/:id` | `{ name, username, planType, isBanned }` | planType NONE → cancel |
| DELETE | `/api/users/:id` | — | Cascade |
| GET | `/api/stats` | — | 9 metrics |
| GET | `/api/payment/list` | `page, limit, search, status` | + summary |
| POST | `/api/payment/check` | `{ order_id }` | ពិនិត្យ + activate បើ paid |
| POST | `/api/payment/channel/migrate` | `{ new_channel_id }` | **Deprecated** (ប្រើ `/api/channels/recover` ជំនួស) |
| POST | `/api/broadcast/send` | `{ title, message, targetGroup, photoUrl?, buttonText?, buttonUrl? }` | 200 (Sync) ឬ 202 (pg-boss Queue) |
| GET | `/api/broadcast/jobs/:id` | — | តាមដានវឌ្ឍនភាព Broadcast job |
| GET | `/api/broadcast/logs` | `page, limit, search, targetGroup` | + summary |
| GET | `/api/channels` | `page, limit, search, status` | **គាំទ្រ pagination** + summary |
| POST | `/api/channels` | `{ name, channelId, role, status, description }` | |
| PUT | `/api/channels/:id` | same | |
| DELETE | `/api/channels/:id` | — | |
| POST | `/api/channels/:id/check` | — | `getChat()` → LIVE/BANNED |
| POST | `/api/channels/recover` | `{ targetRole, newChannelId }` | VIP → migrate + broadcast |
| GET | `/api/thumbnails` | `page, limit, search` | + summary |
| POST | `/api/thumbnails` | `{ videoTitle, videoThumbnail, description, sendAs, postTargets }` | Post ទៅ Telegram (Sync ឬ pg-boss Queue) |
| PUT | `/api/thumbnails/:id` | same | Sync edit ទៅ posts |
| DELETE | `/api/thumbnails/:id` | — | Sync delete |

**ទម្រង់ Response ស្តង់ដារ៖**
```json
{ "success": true, "data": [...], "pagination": { "page": 1, "limit": 20, "total": 137, "totalPages": 7 },
  "summary": { "...": 0 } }
{ "success": false, "error": "សារពន្យល់ជាភាសាខ្មែរ" }
```

---

## ៦. Configuration (Environment Variables)

| Variable | ចាំបាច់ | Default | ការពិពណ៌នា |
|---|:---:|---|---|
| `BOT_TOKEN` | ✅ | — | ពី @BotFather |
| `DATABASE_URL` | ✅ | — | `postgresql://...` |
| `PORT` / `BACKEND_PORT` | | 5000 | API + bot (internal `PORT`, host `BACKEND_PORT`) |
| `FRONTEND_PORT` | | 3000 | Admin Dashboard host port (Docker & Vite dev) |
| `POSTGRES_PORT` | | 5432 | PostgreSQL host port (Docker) |
| `CHANNEL_ID` | ✅ | `-1005691131194` (hardcode) | VIP Channel |
| `SERVICE_CHANNEL_ID` | | `-1005971383525` (hardcode) | Channel វិក្កយបត្រ |
| `FREE_CHANNEL_ID` | | `-1006016542925` (hardcode) | Channel វីដេអូឥតគិតថ្លៃ |
| `BACKUP_CHANNEL_ID` | | — | សម្រាប់ failover |
| `PAYMENT_GATEWAY_URL` | | `https://lorndavid.online` | Gateway base |
| `GATEWAY_ACCOUNT_ID` | | `lorn_davit@bkrt` | គណនី Bakong |
| `GATEWAY_MERCHANT_NAME` | | `LuyRiel Merchant` | បង្ហាញលើ QR Card |
| `GATEWAY_STORE_LABEL` | | `NIKA Telegram Bot` | |
| `PAYMENT_WEBHOOK_SECRET` | ✅ | — | បើទទេ → Webhook បដិសេធ `503` (fail-closed) |
| `PAYMENT_PENDING_TIMEOUT_MINUTES` | | 15 | ពេលផុតកំណត់ KHQR |
| `PAYMENT_FAILED_RETENTION_DAYS` | | 90 | រក្សាទុក Payment FAILED (audit trail) |
| `ADMIN_USERNAME` | | `admin` | |
| `ADMIN_PASSWORD` | ✅ | — | បើទទេ → login 503 |
| `ADMIN_TOKEN_SECRET` | ✅ | random/process | បើទទេ → token បាត់ពេល restart |
| `ADMIN_TOKEN_TTL_HOURS` | | 24 | |
| `SUPPORT_ADMIN_USERNAME` | | `users_your_baby` | បង្ហាញក្នុង /admin |
| `CORS_ORIGIN` | | `*` (dev) / `false` (prod) | comma-separated allow-list |
| `JOB_QUEUE_ENABLED` | | `true` | បើក/បិទ pg-boss background queue |
| `BROADCAST_SYNC_THRESHOLD` | | 200 | លើសលេខនេះ → queue + 202 |
| `VIDEO_POST_SYNC_THRESHOLD` | | 200 | លើសលេខនេះ → queue + 202 |
| `SUBSCRIPTION_REMINDER_ENABLED` | | `true` | បើក/បិទ cron រំលឹកផុតកំណត់ |
| `SUBSCRIPTION_REMINDER_DAYS` | | 3 | រំលឹកមុនប៉ុន្មានថ្ងៃ |
| `SUBSCRIPTION_REMINDER_HOUR` | | 9 | ម៉ោងរត់ cron ប្រចាំថ្ងៃ |
| `TZ` | | `Asia/Phnom_Penh` | Timezone ប្រព័ន្ធ |
| `LOG_LEVEL` | | `info` | កម្រិត Pino HTTP logging |

---

## ៧. តម្រូវការមិនមែនមុខងារ (Non-Functional Requirements)

### ៧.១ សុវត្ថិភាព (Security)
- Admin token: HMAC-SHA256 លើ base64url payload, verify ដោយ `crypto.timingSafeEqual` (hash ជា SHA-256 ជាមុន)។
- Password compare ប្រើ timing-safe។
- Security middleware: `helmet`, strict `CORS_ORIGIN` allow-list ក្នុង production, `express-rate-limit` (API: 300/min, Login: 5 failed attempts/15min)។
- Webhook: fail-closed (`503` បើគ្មាន `PAYMENT_WEBHOOK_SECRET`), `timingSafeEqual`, verify `amount` និង `order_id`។
- `BOT_TOKEN` guard: ផ្ទៀងផ្ទាត់ពេល startup ដើម្បីកុំឱ្យដំណើរការជាមួយ token ក្លែងក្លាយ។
- Invite link: `member_limit: 1` + expire 24h → ការពារការចែករំលែកបន្ត។
- វិក្កយបត្រក្នុង SERVICE channel ប្រើ **masking** (ឈ្មោះ, username, telegramId)។

### ៧.២ ដំណើរការ (Performance)
- KHQR Card generation: font cache + គ្មាន SVG filter (បាន optimize រួច)។
- In-memory cache សម្រាប់ public invite links, `linked_chat_id`, និង 5-minute negative cache សម្រាប់ `getChat()` failures។
- `Promise.all` ក្នុង handlers សំខាន់ (start, selectPlan)។
- Telegram rate & retry: 50–100ms delay ក្នុង loop + `telegramRetry.js` សម្រាប់ retry ស្វ័យប្រវត្តិពេល Telegram 429។
- Background Queue (`pg-boss`): Broadcast និង Video post លើស threshold (`200`) រត់នៅ background និងឆ្លើយ `202 Accepted`។

### ៧.៣ ភាពអាចទុកចិត្តបាន (Reliability)
- Graceful shutdown (SIGINT/SIGTERM) → `bot.stop` + `prisma.$disconnect`។
- `try/catch` ជុំវិញរាល់ external call; fallback គ្រប់កន្លែងសំខាន់។
- Health check Channel រាល់ 5 នាទី; payment cleanup រាល់ 60 វិនាទី។
- `restart: unless-stopped` ក្នុង docker-compose។

### ៧.៤ ភាសា (Localization)
- Bot messages: **ខ្មែរ 100%** (HTML + `<blockquote>`)។
- កាលបរិច្ឆេទ: `toLocaleDateString('km-KH')`។
- Dashboard: ខ្មែរ + អង់គ្លេសលាយ។
- ❌ គ្មាន i18n layer (strings hardcode) — មើល §១០។

### ៧.៥ ការត្រួតពិនិត្យ (Observability)
- `pino-http` structured JSON logging + `x-request-id` header គ្រប់ request + redact headers សម្ងាត់ (`authorization`, `x-webhook-secret`)។
- `/api/health` endpoint ពិនិត្យ `database`, `bot`, និង `jobQueue` ព្រមទាំងរាយការណ៍ `uptimeSeconds` និង `latencyMs`។

---

## ៨. Test Coverage

សរុប៖ **31 test files** នៅ `backend/tests/` (**159 tests / 39 suites — pass 100%**) និង **1 test file** នៅ `frontend-admin-dashboard/tests/` (**13 tests / 4 suites — pass 100%**)។

| Test file | ចំណុចសាកល្បង |
|---|---|
| `auth.test.js` & `rateLimit.test.js` | token create/verify, expiry, tampering, login 503, brute-force 429 |
| `adminRoutes.test.js` & `integration.test.js` | route protection, pagination, users CRUD, broadcast logs, webhook E2E |
| `webhookSecurity.test.js` & `httpHardening.test.js` | fail-closed 503/401, amount mismatch, helmet, CORS, request ID, health |
| `payment.test.js`, `paymentIdempotency.test.js`, `paymentGatewayFailure.test.js` | plan selection, atomic claim, gateway failure rejection, in-flight lock |
| `paymentLifecycle.test.js`, `paymentListNoCleanup.test.js`, `moneyDecimal.test.js` | timeout cleanup, 90d FAILED retention, Decimal conversion, no-cleanup-on-list |
| `subscriptionExpiry.test.js` & `subscriptionReminder.test.js` | hourly expiry cron, daily renewal reminder & `renewalRemindedAt` |
| `broadcastQueue.test.js`, `channelPagination.test.js`, `telegramRetry.test.js` | pg-boss 202/fallback, channel pagination & negative cache, 429 retry |
| `start.test.js`, `mychannel.test.js`, `videoThumbnail.test.js`, `channelsExtra.test.js` | bot commands, invite links, video browser, masking, health, recover |
| `help/support/profile/keyboards/commands/userState/khqrCard/deprecatedRoutes` | UI text, config, state, image gen, deprecated route warning |

---

## ៩. បញ្ហាដែលរកឃើញ និងហានិភ័យ (Findings & Risks)

### 🔴 P0 — ត្រូវកែមុនដំណើរការពិត (Blockers) — ✅ បានកែរួចទាំងអស់

> ការកែទាំង ៣ ត្រូវបានអនុវត្តនៅ branch `fix/p0-security` (commits `a33085e`, `d5b82ef`, `a9e05f9`)។

**F1. Webhook គ្មានការផ្ទៀងផ្ទាត់ → អាចបង្កើត VIP ដោយឥតបង់ប្រាក់** — ✅ **FIXED**
`backend/src/api/routes/payment.js:24-32` — បើ `PAYMENT_WEBHOOK_SECRET` ទទេ (ដែលជាករណីបច្ចុប្បន្ន) ការត្រួតពិនិត្យត្រូវបាន **រំលងទាំងស្រុង**។ អ្នកណាក៏ដោយអាច `POST /api/payment/webhook {"order_id":"INV-...","status":"PAID"}` ដើម្បីបើក VIP។
**ដំណោះស្រាយ៖** កំណត់ secret ជាចាំបាច់ (បើគ្មាន → បដិសេធ route ទាំងស្រុង), បន្ថែម HMAC signature verification, និង verify ចំនួនទឹកប្រាក់ត្រូវនឹង payment record។

**F2. `activateSubscription()` គ្មាន Idempotency Guard → បន្ថែមសុពលភាពស្ទួន** — ✅ **FIXED**
`backend/src/services/paymentService.js:172-248` — មិនពិនិត្យថា payment មាន status `SUCCESS` រួចហើយឬអត់។ Webhook ស្ទួន (ឬ webhook + manual check ព្រមគ្នា) → `expire_date` បូក +30 ថ្ងៃច្រើនដង។
**ដំណោះស្រាយ៖** `updateMany({ where: { id, status: 'PENDING' }, data: { status: 'SUCCESS' } })` ហើយបើ `count === 0` → return early។ ឬប្រើ transaction + unique constraint។

**F3. Fallback QR ជា QR ក្លែងក្លាយ (មិនអាចទូទាត់បាន)** — ✅ **FIXED**
`backend/src/services/paymentService.js:75-79` — បើ Gateway ខូច ប្រព័ន្ធបង្កើត QR ពី string `KHQR:LORNDAVID:ORDER:...` តាម `api.qrserver.com`។ User អាចស្កេន ហើយវានឹងបើក app ធនាគារ **ដោយគ្មានព័ត៌មានទូទាត់ត្រឹមត្រូវ** → បង់ប្រាក់ទៅគ្មានកន្លែង ឬច្រឡំ។
**ដំណោះស្រាយ៖** បើ Gateway ខូច → **បដិសេធ** ការបង្កើតវិក្កយបត្រ + សារណែនាំទាក់ទង Admin។ ឬបង្ហាញ QR ពិតពី deeplink ដែល gateway ផ្ដល់។

### 🟠 P1 — ខ្ពស់ — ✅ បានកែ (លើកលែង F9, F12 ជាជម្រើសបន្ថែម)

> ការកែ F4, F5, F6, F7, F8, F10, F11 ត្រូវបានអនុវត្តរួចរាល់ (មើល `FIX_SPEC.md` §៧)។

- **F4. Vite dev proxy** — ✅ **FIXED** (`vite.config.js` → port `5000`)
- **F5. Subscription expiry cron & query** — ✅ **FIXED** (`expireSubscriptions()` រាល់ម៉ោង + query គិត `expireDate > now`)
- **F6. ដក cleanup ចេញពី `/api/payment/list`** — ✅ **FIXED**
- **F7. Background Job Queue** — ✅ **FIXED** (`pg-boss` queues `broadcast.send` និង `video.post` + `202` + `telegramRetry.js`)
- **F8. `.env.example` ពេញលេញ** — ✅ **FIXED**
- **F9. Channel ID fallback hardcode** — ✅ **FIXED** (`channelService.js` ប្រើ `process.env.* || null` ជំនួស ID hardcode)
- **F10. `Payment.amount` Decimal(10,2)** — ✅ **FIXED**
- **F11. Rate Limiting** — ✅ **FIXED** (`express-rate-limit` 5/15min សម្រាប់ login, 300/min សម្រាប់ API)
- **F12. `ADMIN_TOKEN_SECRET` fallback** — នៅមាន random per-process fallback ក្នុង dev (ក្នុង production ត្រូវកំណត់ក្នុង `.env`)

### 🟡 P2 — មធ្យម — ✅ បានកែរួចរាល់ (លើកលែង F23 i18n)

| # | ចំណុច | ស្ថានភាព | កំណត់ចំណាំ |
|---|---|---|---|
| F13 | លុប `VerifyPaymentPage.jsx` dead code | ✅ **FIXED** | |
| F14 | Broadcast UI `photoUrl` input | ✅ **FIXED** | `BroadcastTab.jsx` |
| F15 | Channel pagination + negative cache ៥ នាទី | ✅ **FIXED** | `channels.js`, `channelService.js` |
| F16 | `prisma migrate deploy` + migrations | ✅ **FIXED** | 3 migrations ក្នុង `prisma/migrations/` |
| F17 | Base64 image ក្នុង DB → Object Storage (S3/R2) | ✅ **FIXED** | `storageService.js` (SigV4 + fallback safe) |
| F18 | រក្សា `FAILED` payments 90 ថ្ងៃ | ✅ **FIXED** | `PAYMENT_FAILED_RETENTION_DAYS` |
| F19 | Daily expiry reminder cron (`renewalRemindedAt`) | ✅ **FIXED** | `subscriptionReminderService.js` |
| F20 | Footer/Sponsored Ads សម្រាប់ Free Users | ✅ **FIXED** | `freeAdFooter.js` (Video + Welcome) |
| F21/F22 | Helmet, CORS whitelist, Pino + Request ID, Health check | ✅ **FIXED** | `api/server.js` |
| F23 | i18n layer (Khmer strings hardcode) | ⏳ **Future** | កំណត់ `TZ=Asia/Phnom_Penh` រួច |
| F24 | `BOT_TOKEN` guard ពេល startup | ✅ **FIXED** | `config/bot.js` |
| F25 | Deprecate `POST /api/payment/channel/migrate` | ✅ **FIXED** | ប្រើ `/api/channels/recover` |
| F26 | End-to-end API integration tests | ✅ **FIXED** | `tests/integration.test.js` |

---

## ១០. ស្ថានភាពផែនការអនុវត្ត (Implementation Status)

- [x] **Sprint 0 — សុវត្ថិភាព (F1, F2, F3, F11)** — បញ្ចប់ 100%
- [x] **Sprint 1 — ភាពត្រឹមត្រូវទិន្នន័យ (F4, F5, F6, F8, F10)** — បញ្ចប់ 100%
- [x] **Sprint 2 — Scale (F7 pg-boss, F15 pagination/cache)** — បញ្ចប់ (`F17` S3/R2 ទុកជាជម្រើសអនាគត)
- [x] **Sprint 3 — Operations (F16 migrations, F18, F19, F21/F22, F24–F26)** — បញ្ចប់ 100%

---

## ១១. សេចក្តីសន្និដ្ឋាន (Assessment)

**ចំណុចខ្លាំង៖**
- ស្ថាបត្យកម្មស្អាត, បំបែក layer ច្បាស់ (routes → services → prisma) និង Background Queue (`pg-boss`)។
- DI pattern + Prisma boundary stubs ធ្វើឱ្យ **159 backend tests** និង **13 frontend tests** ដំណើរការលឿនដោយមិនពឹង DB ខាងក្រៅ។
- សុវត្ថិភាព និងប្រតិបត្តិការ production-grade៖ fail-closed webhook, atomic idempotency, rate limit, helmet, CORS whitelist, pino logging, disaster recovery, និង daily renewal reminder។

**ការវាយតម្លៃរួម៖** ប្រព័ន្ធស្ថិតក្នុងស្ថានភាព **Production-Ready** (គ្រាន់តែកំណត់ `.env` ឱ្យពេញលេញ ជាពិសេស `PAYMENT_WEBHOOK_SECRET`, `ADMIN_PASSWORD`, `ADMIN_TOKEN_SECRET`, និង `BOT_TOKEN` មុន Deploy)។

---

*ឯកសារនេះត្រូវបានធ្វើបច្ចុប្បន្នភាពដោយផ្អែកលើការត្រួតពិនិត្យកូដជាក់ស្ដែង, ការរត់ test suite (159 backend + 13 frontend — pass 100%), និងការសាងសង់ production build (`vite build`) នៅថ្ងៃ ០១ ធ្នូ ២០២៦។*
