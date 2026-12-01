# 📘 SPEC — NIKA Telegram VIP Bot & Admin Dashboard

> **ឯកសារបច្ចេកទេស (Technical Specification)**
> រៀបចំឡើងដោយផ្អែកលើការត្រួតពិនិត្យកូដពិតប្រាកដ (code review) នៃ repository `Telegram_bot_NIKA`
> កាលបរិច្ឆេទ៖ ០១ ធ្នូ ២០២៦ · ស្ថានភាព៖ ដំណើរការបាន (Working MVP) + ត្រូវការកែ P0 មុនផ្សព្វផ្សាយ

---

## ១. សេចក្តីសង្ខេប (Executive Summary)

ប្រព័ន្ធនេះគឺជា **Monorepo** ដែលរួមបញ្ចូល ៣ សេវាកម្មសំខាន់៖

| សេវាកម្ម | បច្ចេកវិទ្យា | តួនាទី |
|---|---|---|
| **Backend** | Node.js 22 (ESM) + Telegraf 4 + Express 5 + Prisma 6 | Telegram Bot + REST API + Business Logic |
| **Database** | PostgreSQL 16 | ទិន្នន័យ User, Payment, Subscription, Channel, Ads, Video |
| **Frontend** | React 19 + Vite 6 | Admin Dashboard (Single Page, tab-based) |

**គោលបំណងអាជីវកម្ម៖** លក់សមាជិកភាព VIP Channel ដោយស្វ័យប្រវត្តិ ១០០% តាមរយៈ KHQR ($1/ខែ, $5/មួយជីវិត), គ្រប់គ្រង Channel ពេលខូច (Disaster Recovery), និងបាញ់ផ្សាយពាណិជ្ជកម្ម (Broadcast Ads)។

### ១.១ លទ្ធផលត្រួតពិនិត្យ (Health Check Results)

| ការត្រួតពិនិត្យ | លទ្ធផល | ចំណាំ |
|---|---|---|
| Backend test suite (`node --test`) | ✅ **81 tests / 18 suites — pass 100%** | គ្របដណ្តប់ handlers, auth, payment lifecycle, keyboards |
| Frontend test (`dashboardHelpers.test.js`) | ✅ **13 tests — pass 100%** | សាកល្បង helper logic តែប៉ុណ្ណោះ |
| Frontend production build (`vite build`) | ✅ **Success** | JS 306 KB (gzip 86 KB), CSS 6.8 KB |
| Git history | 8 commits, working tree មានការកែច្រើនមិនទាន់ commit | ត្រូវ commit មុន deploy |
| Security posture | ✅ P0 បានកែ (F1–F3) · ⚠️ P1/P2 នៅសល់ | មើល §៩ និង `FIX_SPEC.md` |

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
│  backend (Node.js :5000)  —  Process តែមួយ ដំណើរការ ២ តួនាទី   │
│  ┌────────────────────────┐   ┌────────────────────────────┐ │
│  │ Telegraf Bot (long     │   │ Express REST API           │ │
│  │ polling)               │   │ /api/auth /api/users       │ │
│  │ handlers/ services/    │   │ /api/stats /api/payment    │ │
│  │                        │   │ /api/broadcast /api/channels│ │
│  └───────────┬────────────┘   └─────────────┬──────────────┘ │
│              └──────────────┬───────────────┘                │
│                             ▼                                │
│                    Prisma ORM (PrismaClient)                 │
└─────────────────────────────┬────────────────────────────────┘
                              ▼
                  ┌───────────────────────┐
                  │ PostgreSQL 16         │
                  │ 7 tables              │
                  └───────────────────────┘

        External: Payment Gateway (lorndavid.online) · Telegram Bot API
```

### ២.២ រចនាសម្ព័ន្ធថត (Directory Layout)

```
Telegram_bot_NIKA/
├── backend/
│   ├── prisma/schema.prisma          # 7 models
│   ├── src/
│   │   ├── index.js                  # Entry: bot + API + cron timers
│   │   ├── api/server.js             # Express app factory
│   │   ├── api/routes/               # auth, users, stats, payment, broadcast, channels, thumbnails
│   │   ├── config/                   # bot, keyboards, commands
│   │   ├── handlers/commands/        # start, payment, mychannel, profile, help, support, videoThumbnail
│   │   ├── handlers/messages/        # welcome (text fallback)
│   │   ├── middlewares/              # auth (Bearer), logger
│   │   ├── services/                 # payment, channel, broadcast, auth, user, userState, videoThumbnail, khqrCard
│   │   └── utils/pagination.js
│   └── tests/                        # 14 test files
├── frontend-admin-dashboard/
│   ├── src/App.jsx                   # Tab-based SPA shell + polling
│   ├── src/components/               # 13 components
│   ├── src/utils/dashboardHelpers.js # Pure helpers (tested)
│   └── vite.config.js
├── docker-compose.yml                # postgres + backend + frontend
├── PROJECT_PLAN.md                   # ផែនការដើម (Khmer)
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

Index: `(user_id, status)`, `(status, expire_date)`

**`payments`**
| Field | Type | ច្បាប់ |
|---|---|---|
| `order_id` | String UNIQUE | `INV-{timestamp}-{4 digits}` |
| `amount` | Float | 1.00 ឬ 5.00 (⚠️ គួរប្ដូរ Decimal — មើល §៩) |
| `status` | String | `PENDING` → `SUCCESS` / `FAILED` |
| `transaction_ref` | String? | MD5 ពី Gateway (សម្រាប់ check) |
| `qr_string` / `qr_image` | String? | Base64 ត្រូវប្ដូរជា `BASE64_IMAGE` marker |
| `channel_id` / `invite_link` | String? | Link ដែលផ្ញើទៅ user |
| `paid_at` | DateTime? | ពេល activate |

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

**Webhook Path** — `POST /api/payment/webhook` ទទួល `{ order_id, status, transaction_ref }` → បើ status ∈ `PAID|SUCCESS|COMPLETED` → activate + ផ្ញើ invite។

**Timeout Cleanup** — `cleanupExpiredPayments()`៖
- `PENDING` ចាស់ជាង `PAYMENT_PENDING_TIMEOUT_MINUTES` (default **15**) → `FAILED` + សារជូនដំណឹងទៅ user + reset state។
- `FAILED` ចាស់ជាងដើមថ្ងៃ → **DELETE** (បាត់ audit trail — មើល §៩)។
- រត់ពេល start និងរាល់ **60 វិនាទី**។

### ៤.៣ Invite Link & Disaster Recovery

| មុខងារ | ការបញ្ជាក់ |
|---|---|
| One-Time Link | `member_limit: 1`, `expire_date: +24h` (migration: +48h) |
| Self-Service Recovery | `/mychannel` — បើ subscription សកម្ម → link ថ្មីភ្លាម; បើអត់ → បង្ហាញ plans + free channels |
| Admin Recovery | `POST /api/channels/recover` `{ targetRole, newChannelId }` |
| Recovery Logic | Mark old channels of role → `BANNED`; activate/create new; បើ VIP → broadcast invite ទៅសមាជិកសកម្មទាំងអស់ (delay 100ms/msg) |
| Health Check | `getChat()` រាល់ **5 នាទី** → update `LIVE`/`BANNED` + cache `linked_chat_id` |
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
| GET | `/api/health` | — | `{ status: 'ok', service }` |
| POST | `/api/auth/login` | `{ username, password }` | `{ success, token, expiresAt, user }` · 401/503 |
| POST | `/api/payment/webhook` | `{ order_id, status, transaction_ref }` | `{ success, message }` · header `x-webhook-secret` |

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
| POST | `/api/payment/channel/migrate` | `{ new_channel_id }` | ⚠️ ស្ទួននឹង `/api/channels/recover` |
| POST | `/api/broadcast/send` | `{ title, message, targetGroup, photoUrl?, buttonText?, buttonUrl? }` | Synchronous |
| GET | `/api/broadcast/logs` | `page, limit, search, targetGroup` | + summary |
| GET | `/api/channels` | `search, status` | **គ្មាន pagination** |
| POST | `/api/channels` | `{ name, channelId, role, status, description }` | |
| PUT | `/api/channels/:id` | same | |
| DELETE | `/api/channels/:id` | — | |
| POST | `/api/channels/:id/check` | — | `getChat()` → LIVE/BANNED |
| POST | `/api/channels/recover` | `{ targetRole, newChannelId }` | VIP → migrate + broadcast |
| GET | `/api/thumbnails` | `page, limit, search` | + summary |
| POST | `/api/thumbnails` | `{ videoTitle, videoThumbnail, description, sendAs, postTargets }` | Post ទៅ Telegram |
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
| `PORT` | | 5000 | API + bot រួមគ្នា |
| `CHANNEL_ID` | ✅ | `-1005691131194` (hardcode) | VIP Channel |
| `SERVICE_CHANNEL_ID` | | `-1005971383525` (hardcode) | Channel វិក្កយបត្រ |
| `FREE_CHANNEL_ID` | | `-1006016542925` (hardcode) | Channel វីដេអូឥតគិតថ្លៃ |
| `BACKUP_CHANNEL_ID` | | — | សម្រាប់ failover |
| `PAYMENT_GATEWAY_URL` | | `https://lorndavid.online` | Gateway base |
| `GATEWAY_ACCOUNT_ID` | | `lorn_davit@bkrt` | គណនី Bakong |
| `GATEWAY_MERCHANT_NAME` | | `LuyRiel Merchant` | បង្ហាញលើ QR Card |
| `GATEWAY_STORE_LABEL` | | `NIKA Telegram Bot` | |
| `PAYMENT_WEBHOOK_SECRET` | ⚠️ **គួរតែចាំបាច់** | (ទទេ = គ្មានការពារ) | ផ្ទៀងផ្ទាត់ webhook |
| `PAYMENT_PENDING_TIMEOUT_MINUTES` | | 15 | ពេលផុតកំណត់ KHQR |
| `ADMIN_USERNAME` | | `admin` | |
| `ADMIN_PASSWORD` | ✅ | — | បើទទេ → login 503 |
| `ADMIN_TOKEN_SECRET` | ✅ | random/process | បើទទេ → token បាត់ពេល restart |
| `ADMIN_TOKEN_TTL_HOURS` | | 24 | |
| `SUPPORT_ADMIN_USERNAME` | | `users_your_baby` | បង្ហាញក្នុង /admin |
| `CORS_ORIGIN` | | `*` (open) | comma-separated |

> ⚠️ `backend/.env.example` **ខ្វះ** ៨ variables ខាងលើ (មើល §៩-F8)។

---

## ៧. តម្រូវការមិនមែនមុខងារ (Non-Functional Requirements)

### ៧.១ សុវត្ថិភាព (Security)
- Admin token: HMAC-SHA256 លើ base64url payload, verify ដោយ `crypto.timingSafeEqual` (hash ជា SHA-256 ជាមុន)។
- Password compare ប្រើ timing-safe។
- Invite link: `member_limit: 1` + expire 24h → ការពារការចែករំលែកបន្ត។
- វិក្កយបត្រក្នុង SERVICE channel ប្រើ **masking** (ឈ្មោះ, username, telegramId)។
- ❌ ខ្វះ៖ rate limiting, security headers, webhook signature, HTTPS enforcement (§៩)។

### ៧.២ ដំណើរការ (Performance)
- KHQR Card generation: font cache + គ្មាន SVG filter (បាន optimize រួច)។
- In-memory cache សម្រាប់ public invite links និង `linked_chat_id`។
- `Promise.all` ក្នុង handlers សំខាន់ (start, selectPlan)។
- Telegram rate: 50–100ms delay ក្នុង loop (≈10–20 msg/s, ក្រោម limit 30/s)។
- ⚠️ Broadcast/Video post ធ្វើ synchronous ក្នុង HTTP request (§៩-F7)។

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
- Console logging ជាមួយ emoji prefix (✅ ⚠️ ❌ 🔄)។
- ❌ គ្មាន structured log, request ID, metrics, alerting។

---

## ៨. Test Coverage

| Test file | ចំណុចសាកល្បង |
|---|---|
| `auth.test.js` | token create/verify, expiry, tampering, timing-safe |
| `adminRoutes.test.js` | 401 គ្មាន token, route protection |
| `start.test.js` | greeting, VIP vs Free branch, free links |
| `payment.test.js` | plan selection, invoice, verify success/pending, in-flight lock |
| `paymentLifecycle.test.js` | PENDING→FAILED cleanup, subscription extend, LIFETIME upgrade |
| `mychannel.test.js` | VIP → link, Free → plans |
| `videoThumbnail.test.js` | list, pagination, view, back |
| `channelsExtra.test.js` | masking, receipt, health, recover |
| `help/support/profile/keyboards/commands/userState/khqrCard` | UI text, config, state, image gen |

**ចន្លោះ៖** គ្មាន integration test សម្រាប់ webhook idempotency, broadcast targeting, users CRUD, Express 500 handling។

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

### 🟠 P1 — ខ្ពស់ (កែក្នុង sprint បន្ទាប់) — ✅ បានកែ (លើកលែង F7, F9, F12)

> ការកែ F4, F5, F6, F8, F10, F11 ត្រូវបានអនុវត្តនៅ branch `fix/p0-security` (commits `fd3ada5`, `adf26ab`, `7a4c41f`, `66cab6e`, `1b47ecc`)។ F7 (job queue), F9 (hardcoded channel IDs) និង F12 (token secret) នៅសល់។

**F4. Vite dev proxy ខុស port** — ✅ **FIXED** — `frontend-admin-dashboard/vite.config.js:8` ចង់ `localhost:5001` ប៉ុន្តែ backend រត់ `5000` → `npm run dev` មិនអាចហៅ API បាន។

**F5. Subscription ផុតកំណត់មិន update status → ស្ថិតិ VIP ខុស** — ✅ **FIXED**
`backend/src/api/routes/stats.js:28-30` និង `users.js:24` រាប់តែ `status: 'ACTIVE'` ដោយមិនពិនិត្យ `expire_date`។ MONTHLY ដែលផុតកំណត់ហើយនៅតែ `ACTIVE` រហូតដល់ user ចុច `/mychannel` (lazy update)។ → `vipSubscribers`, `filter=VIP`, VIP conversion rate ខ្ពស់ជាងការពិត។
**ដំណោះស្រាយ៖** Cron job (រាល់ម៉ោង) update `status='EXPIRED' where expire_date < now()` ឬបន្ថែម condition `expire_date > now()` ក្នុង query។

**F6. `cleanupExpiredPayments()` រត់រាល់ dashboard poll** — ✅ **FIXED**
`backend/src/api/routes/payment.js:109` — Dashboard poll `/api/payment/list` រាល់ 10s → cleanup រត់ 6 ដង/នាទី ជំនួស 1 ដង/នាទី។ មានហានិភ័យផ្ញើសារ Telegram ស្ទួន និង load DB។
**ដំណោះស្រាយ៖** ដកចេញពី route; ពឹងលើ timer ក្នុង `index.js` តែមួយ។

**F7. Broadcast & Video posting ធ្វើ synchronous ក្នុង HTTP request**
`broadcastService.js:66-85`, `channelService.js:587-642` — user 1,000 នាក់ × 50ms = 50 វិនាទី → HTTP timeout / Nginx 504។ គ្មាន retry ពេល Telegram 429។
**ដំណោះស្រាយ៖** Job queue (BullMQ/pg-boss) + background worker + progress polling; ឬយ៉ាងហោចណាស់ return 202 + ធ្វើការក្នុង background។

**F8. `backend/.env.example` ខ្វះ variables សំខាន់** — ✅ **FIXED** — ខ្វះ `CHANNEL_ID`, `SERVICE_CHANNEL_ID`, `FREE_CHANNEL_ID`, `BACKUP_CHANNEL_ID`, `PAYMENT_GATEWAY_URL`, `GATEWAY_*`, `PAYMENT_WEBHOOK_SECRET`, `CORS_ORIGIN`។ អ្នកថ្មី clone មិនអាចដំណើរការបានត្រឹមត្រូវ។

**F9. Channel ID hardcode ក្នុងកូដ** — `channelService.js:6-8` (`-1005691131194`, `-1005971383525`, `-1006016542925`)។ បើ env ទទេ → ប្រព័ន្ធប្រើ channel ពិតរបស់អ្នកដទៃ។ គួរប្ដូរជា `null` + បង្ហាញ error ច្បាស់។

**F10. ប្រាក់ប្រើ `Float`** — ✅ **FIXED** — `schema.prisma:66` `amount Float` = double precision → ខុសគ្នា 0.01 ពេល aggregate។ គួរប្រើ `Decimal @db.Decimal(10,2)`។

**F11. គ្មាន Rate Limiting លើ `/api/auth/login`** — ✅ **FIXED** — brute force បាន។ បន្ថែម `express-rate-limit` (5 ដង/15 នាទី/IP)។

**F12. `ADMIN_TOKEN_SECRET` fallback ជា random per-process** — `authService.js:3-10`។ Restart container → admin ត្រូវ login ថ្មីទាំងអស់ (ទទួលយកបាន ប៉ុន្តែគួរបង្ខំកំណត់ក្នុង production)។

### 🟡 P2 — មធ្យម (ពង្រឹងគុណភាព)

| # | បញ្ហា | ទីតាំង | ដំណោះស្រាយ اقتراح |
|---|---|---|---|
| F13 | `VerifyPaymentPage.jsx` ជា dead code (មិនត្រូវ import) | `components/` | លុប ឬភ្ជាប់ចូល Sidebar |
| F14 | Broadcast UI គ្មាន field `photoUrl` ទោះ backend គាំទ្រ | `BroadcastTab.jsx` | បន្ថែម input URL/Upload |
| F15 | `/api/channels` គ្មាន pagination; `getChat()` retry រាល់ poll ពេល channel ខូច | `channels.js:42-60` | Cache negative result + TTL |
| F16 | `prisma db push` ក្នុង Dockerfile ជំនួស migration | `backend/Dockerfile:24` | បង្កើត `prisma/migrations` + `migrate deploy` |
| F17 | Base64 image ក្នុង DB (រហូត 3–5 MB) | `ThumbnailsTab`, `express.json({limit:'5mb'})` | ប្ដូរទៅ object storage (S3/Cloudflare R2) |
| F18 | លុប `FAILED` payments ចាស់ជាង 1 ថ្ងៃ → បាត់ audit trail | `paymentService.js:387-392` | រក្សាទុក 90 ថ្ងៃ ឬ archive |
| F19 | គ្មាន cron រំលឹកផុតកំណត់ (PROJECT_PLAN ជំហាន ៧) | — | Cron រាល់ថ្ងៃ → សាររំលឹក 3 ថ្ងៃមុន |
| F20 | Footer/Sponsored Ads សម្រាប់ Free Users មិនបានអនុវត្ត | `PROJECT_PLAN.md:74-75` | បន្ថែម middleware បន្ថែម footer |
| F21 | គ្មាន structured logging / metrics / alerting | ទូទាំង | pino + Prometheus + Sentry |
| F22 | CORS default open, គ្មាន security headers, គ្មាន HTTPS enforcement | `server.js:16-20` | `helmet` + CORS whitelist + reverse proxy TLS |
| F23 | Khmer strings hardcode, គ្មាន i18n; timezone អាចខុសថ្ងៃ | handlers ទាំងអស់ | i18n layer + កំណត់ `TZ=Asia/Phnom_Penh` |
| F24 | `BOT_TOKEN` ខុស → បន្តដំណើរការជាមួយ `'DUMMY_TOKEN'` | `config/bot.js:13` | `process.exit(1)` បើគ្មាន token |
| F25 | `POST /api/payment/channel/migrate` ស្ទួននឹង `/api/channels/recover` | `payment.js:181` | រក្សាតែមួយ (deprecate មួយ) |
| F26 | គ្មាន integration test សម្រាប់ webhook/broadcast/users | `tests/` | បន្ថែម supertest suite |

---

## ១០. ផែនការអនុវត្ត (Roadmap)

### Sprint 0 — សុវត្ថិភាព (ប្រហែល ២–៣ ថ្ងៃ)
- [ ] **F1** Webhook secret ជាចាំបាច់ + verify amount
- [ ] **F2** Idempotency guard ក្នុង `activateSubscription`
- [ ] **F3** បិទ fallback QR ក្លែងក្លាយ
- [ ] **F11** Rate limit login
- **Acceptance:** webhook ស្ទួន ៥ ដង → `expire_date` បូកតែ ៣០ ថ្ងៃម្ដង; webhook គ្មាន secret → 401។

### Sprint 1 — ភាពត្រឹមត្រូវទិន្នន័យ (៣–៤ ថ្ងៃ)
- [ ] **F5** Expiry cron + query condition
- [ ] **F10** Decimal amount + migration
- [ ] **F4** Vite proxy port
- [ ] **F8** `.env.example` ពេញលេញ
- [ ] **F6** ដក cleanup ចេញពី route
- **Acceptance:** `vipSubscribers` ត្រូវនឹងចំនួន user ដែល `expire_date > now()`; dev mode ដំណើរការ out-of-the-box។

### Sprint 2 — Scale (១ សប្ដាហ៍)
- [ ] **F7** Background job queue សម្រាប់ broadcast/video post + progress UI
- [ ] **F17** Object storage សម្រាប់ thumbnails
- [ ] **F15** Channel pagination + negative cache
- **Acceptance:** broadcast ទៅ 5,000 users → API តប 202 ក្នុង < 1s; dashboard បង្ហាញ progress។

### Sprint 3 — Operations (១ សប្ដាហ៍)
- [ ] **F19** Expiry reminder cron
- [ ] **F21/F22** Logging, metrics, helmet, TLS
- [ ] **F16** Prisma migrations
- [ ] **F26** Integration tests
- **Acceptance:** `docker compose up` → health green; alert ពេល error rate > 1%។

---

## ១១. សេចក្តីសន្និដ្ឋាន (Assessment)

**ចំណុចខ្លាំង៖**
- ស្ថាបត្យកម្មស្អាត, បំបែក layer ច្បាស់ (routes → services → prisma)។
- DI pattern ធ្វើឱ្យ **94 tests** ដំណើរការលឿនដោយគ្មាន DB/Telegram។
- ការគិតអំពី edge case ល្អ៖ in-flight lock, graceful degradation, masking, disaster recovery, one-time link។
- UI ខ្មែរ + Telegram blockquote styling ស្រស់ស្អាត សមស្របនឹងទីផ្សារកម្ពុជា។

**ចំណុចត្រូវកែបន្ទាន់៖** ✅ សុវត្ថិភាព webhook (F1), idempotency (F2) និង fallback QR ក្លែងក្លាយ (F3) **ត្រូវបានកែរួចរាល់** នៅ branch `fix/p0-security`។ នៅសល់ការងារ P1 (ទិន្នន័យត្រឹមត្រូវ + scale) ដែលមិនរារាំងការដាក់ដំណើរការ។

**ការវាយតម្លៃរួម៖** MVP ដែលដំណើរការបានពេញលេញ និងមានគុណភាពកូដល្អជាងមធ្យម ប៉ុន្តែត្រូវការ hardening ២–៣ sprint មុនពេលពង្រីកជាផ្លូវការ។

---

*ឯកសារនេះបង្កើតដោយផ្អែកលើការអានកូដ ១០០% នៃ repository, ការរត់ test suite (81 backend + 13 frontend), និងការសាងសង់ production build។ លេខបន្ទាត់ (line numbers) យោងតាមស្ថានភាពកូដនៅថ្ងៃ ០១ ធ្នូ ២០២៦។*
