# 🔐 DEPLOY SPEC — ការកំណត់ `PAYMENT_WEBHOOK_SECRET` មុន Deploy

> **ឯកសារបញ្ជាក់ជំហានដាក់ពាក្យសម្ងាត់ Webhook សម្រាប់ Production**
> ពាក់ព័ន្ធនឹង៖ F1 (`a33085e`) — Webhook Security
> កាលបរិច្ឆេទ៖ ០១ ធ្នូ ២០២៦ · ស្ថានភាព៖ **ចាំបាច់មុន Deploy**

---

## ០. ស្ថានភាពបច្ចុប្បន្ន (Status)

| ជំហាន | ស្ថានភាព | ចំណាំ |
|---|---|---|
| ① បង្កើត secret (hex ៦៤ តួ) | ✅ រួចរាល់ | បង្កើតដោយ `openssl rand -hex 32` |
| ② ដាក់ក្នុង `.env` និង `backend/.env` | ✅ រួចរាល់ | តម្លៃដូចគ្នា ១០០% ទាំងពីរ |
| ③ កំណត់ header នៅ Gateway | ⏳ **នៅសល់** | ត្រូវចម្លងតម្លៃទៅ lorndavid.online |
| ④ Restart backend | ⏳ នៅសល់ | `docker compose up -d --force-recreate backend` |
| ⑤ តេស្ត E2E បង់ប្រាក់ពិត | ⏳ នៅសល់ | មើល §៨.៣ |

**ការផ្ទៀងផ្ទាត់ក្នុងម៉ាស៊ីន (បានធ្វើរួច)** — ដំណើរការ API ពិតដោយផ្ទុក `.env`៖

```
no-header   -> 401 (expect 401)
wrong       -> 401 (expect 401)
correct     -> 400 (expect 400 = past auth, missing order_id)
```

> ✅ បញ្ជាក់ថា secret ត្រូវបានផ្ទុក និងអនុវត្តត្រឹមត្រូវ។

### របៀបចម្លងតម្លៃទៅ Gateway (ដោយមិនបង្ហាញក្នុង chat)

```bash
cd "D:/Desktop/Telegram_bot_NIKA"
grep '^PAYMENT_WEBHOOK_SECRET=' .env | cut -d= -f2
```

ឬបើកឯកសារ `.env` ដោយផ្ទាល់ រួចចម្លងបន្ទាត់ `PAYMENT_WEBHOOK_SECRET=...`។

---

## ១. គោលបំណង

ការកែ **F1** បានធ្វើឱ្យ `PAYMENT_WEBHOOK_SECRET` ក្លាយជា **តម្រូវការចាំបាច់ (mandatory)** មិនមែនជា optional ទៀតទេ។ ឯកសារនេះពន្យល់៖

1. ហេតុអ្វីត្រូវការ secret នេះ
2. របៀបបង្កើត និងដាក់វាត្រឹមត្រូវ (Local vs Docker)
3. របៀបកំណត់វានៅខាង Payment Gateway
4. របៀបផ្ទៀងផ្ទាត់ថាដំណើរការ
5. អ្វីកើតឡើងបើមិនកំណត់ (degraded mode)
6. របៀបបង្វិល (rotate) និងដោះស្រាយបញ្ហា

---

## ២. ហេតុអ្វីត្រូវការ (Threat Model)

**មុនការកែ:** បើ `PAYMENT_WEBHOOK_SECRET` ទទេ កូដបាន **រំលង** ការត្រួតពិនិត្យទាំងស្រុង។

```js
// ❌ កូដចាស់ — fail-open
if (expectedSecret) { /* ត្រួតពិនិត្យ */ }
```

ន័យថា អ្នកណាក៏ដោយដែលដឹង `order_id` អាចហៅ៖

```bash
curl -X POST https://your-domain/api/payment/webhook \
  -H "Content-Type: application/json" \
  -d '{"order_id":"INV-1733xxxx-1234","status":"PAID"}'
```

→ ប្រព័ន្ធនឹង Activate VIP **ដោយគ្មានការទូទាត់**។

**ក្រោយការកែ:** គ្មាន secret = គ្មាន Webhook។

```js
// ✅ កូដថ្មី — fail-closed
if (!expectedSecret) return res.status(503)...;
if (!timingSafeEqualStr(provided, expectedSecret)) return res.status(401)...;
```

---

## ៣. តារាងលទ្ធផល HTTP (Response Matrix)

នេះជា **សេចក្ដីសន្យា (contract)** ដែលត្រូវផ្ទៀងផ្ទាត់បន្ទាប់ពី deploy៖

| ស្ថានភាព | Secret កំណត់? | Header ត្រូវ? | Body | HTTP | អត្ថន័យ |
|---|---|---|---|---|---|
| គ្មាន secret ក្នុង env | ❌ | — | — | **503** | Webhook ត្រូវបិទទាំងស្រុង |
| មាន secret តែគ្មាន header | ✅ | ❌ | — | **401** | បដិសេធ — មិនមែនមកពី Gateway |
| Header ខុស | ✅ | ❌ | — | **401** | ដូចខាងលើ |
| Header ត្រូវ តែគ្មាន `order_id` | ✅ | ✅ | `{}` | **400** | Payload មិនពេញលេញ |
| Header ត្រូវ + `order_id` មិនស្គាល់ | ✅ | ✅ | `{order_id:"INV-X"}` | **404** | គ្មានវិក្កយបត្រនេះក្នុង DB |
| Header ត្រូវ + ចំនួនទឹកប្រាក់ខុស | ✅ | ✅ | `{order_id, amount:1}` តែ DB=5 | **400** | Amount mismatch |
| ទាំងអស់ត្រូវ | ✅ | ✅ | ត្រឹមត្រូវ | **200** | Activate + ផ្ញើ Invite |
| Webhook ស្ទួន | ✅ | ✅ | ដូចគ្នា | **200** | `already processed` (F2) — មិនបន្ថែមថ្ងៃ |

**Header ដែលទទួលយក:** `x-webhook-secret` (អាចប្រើ `x-api-key` ជំនួសបាន)។

---

## ៤. តម្រូវការជាមុន (Prerequisites)

- [ ] Backend ដំណើរការលើ commit `a33085e` ឬថ្មីជាងនេះ
- [ ] ចូលដំណើរការ Payment Gateway (lorndavid.online) បាន — ដើម្បីកំណត់ header
- [ ] ចូលដំណើរការ server / container បាន (សម្រាប់ restart)
- [ ] មានសិទ្ធិកែ `.env`

> ⚠️ **កុំប្រើ secret ដូច `ADMIN_TOKEN_SECRET`** — ត្រូវប្រើតម្លៃដាច់ដោយឡែក ព្រោះបើមួយលេចធ្លាយ មួយទៀតមិនត្រូវរងគ្រោះ។

---

## ៥. ជំហានទី ១ — បង្កើត Secret

Secret ត្រូវជា **hex ៦៤ តួអក្សរ** (32 bytes)។ ហេតុអ្វី hex? ព្រោះវាគ្មានតួអក្សរពិសេស (`#`, `$`, `"`, ដកឃ្លា) ដែលអាចធ្វើឱ្យ `.env` អានខុស។

### macOS / Linux / Git Bash
```bash
openssl rand -hex 32
```

### Windows (បើគ្មាន openssl)
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### PowerShell
```powershell
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
```

**លទ្ធផលគំរូ (កុំប្រើតម្លៃនេះ):**
```
9f3c1a7e5b2d84c6f0a1e9d3b7c5f284a6d0e8b1c3f5a7d9e2b4c6f8a0d1e3b5
```

> 🔒 រក្សាទុកក្នុង Password Manager (1Password / Bitwarden) ឬ Secret Manager។ **កុំ** ផ្ញើតាម Telegram ឬ chat។

---

## ៦. ជំហានទី ២ — ដាក់ក្នុង `.env`

### ករណី A — Local Development (`npm run dev`)

Backend អានឯកសារ **`backend/.env`** (ព្រោះ `dotenv.config()` រត់ពី cwd = `backend/`)។

```dotenv
# backend/.env
PAYMENT_WEBHOOK_SECRET=9f3c1a7e5b2d84c6f0a1e9d3b7c5f284a6d0e8b1c3f5a7d9e2b4c6f8a0d1e3b5
```

### ករណី B — Docker Compose (Production)

`docker-compose.yml` អានពី **`.env` នៅ root** ដើម្បីជំនួស `${PAYMENT_WEBHOOK_SECRET}`។

```dotenv
# .env (root, ក្បែរ docker-compose.yml)
PAYMENT_WEBHOOK_SECRET=9f3c1a7e5b2d84c6f0a1e9d3b7c5f284a6d0e8b1c3f5a7d9e2b4c6f8a0d1e3b5
```

### តារាងសង្ខេប — ដាក់ត្រូវកន្លែង

| របៀបដំណើរការ | ឯកសារត្រូវកែ | ហេតុអ្វី |
|---|---|---|
| `cd backend && npm run dev` | `backend/.env` | dotenv អានពី cwd |
| `docker compose up` | `.env` (root) | Compose interpolate `${...}` |
| ទាំងពីរ (កំពុងផ្លាស់ប្ដូរ) | កែ**ទាំងពីរ** | តម្លៃត្រូវដូចគ្នា |

> ⚠️ បើកែតែ `.env` root តែរត់ `npm run dev` → backend នឹងមិនឃើញ secret (503)។

---

## ៧. ជំហានទី ៣ — កំណត់ Header នៅ Gateway

នៅ Dashboard/Config របស់ **lorndavid.online** កំណត់ Webhook URL និង Header៖

```
Webhook URL : https://<your-domain>/api/payment/webhook
Header Name : x-webhook-secret
Header Value: <secret ដូចគ្នា>
```

**បើ Gateway មិនគាំទ្រការកំណត់ header:**

| ជម្រើស | វិធី | ចំណាំ |
|---|---|---|
| A | ទាក់ទងអ្នកគាំទ្រ lorndavid.online សុំបើក custom header | ល្អបំផុត |
| B | ប្រើ Reverse Proxy (Nginx) បន្ថែម header តាម IP whitelist | ត្រូវដឹង IP របស់ Gateway |
| C | ពឹងលើប៊ូតុង "ពិនិត្យការទូទាត់" តែម្នាក់ឯង | ដំណើរការ ប៉ុន្តែមិនស្វ័យប្រវត្តិ ១០០% |

**ជម្រើស B (Nginx) គំរូ:**
```nginx
location = /api/payment/webhook {
    allow 203.0.113.10;   # IP របស់ Gateway
    deny all;
    proxy_set_header x-webhook-secret "9f3c...e3b5";
    proxy_pass http://backend:5000;
}
```

---

## ៨. ជំហានទី ៤ — Restart និងផ្ទៀងផ្ទាត់

`process.env` ត្រូវបានអានពេល process ចាប់ផ្ដើម → **ត្រូវ restart**។

```bash
# Docker
docker compose up -d --force-recreate backend
docker compose logs -f backend | head -40

# Local
# Ctrl+C រួច npm run dev ម្ដងទៀត
```

### ៤.១ ត្រួតពិនិត្យថា secret ត្រូវបានផ្ទុក

```bash
docker compose exec backend printenv PAYMENT_WEBHOOK_SECRET
```
- បើចេញ hex ៦៤ តួ → ✅ ត្រឹមត្រូវ
- បើចេញបន្ទាត់ទទេ → ❌ Compose មិនឃើញ `.env` (មើល §១១)

### ៤.២ តេស្ត ៤ ករណី (ចម្លងដោយត្រង់)

```bash
BASE=http://localhost:5000
SECRET=<ដាក់ secret របស់អ្នក>

# ① គ្មាន header → ត្រូវបាន 401
curl -s -o /dev/null -w "%{http_code}\n" -X POST $BASE/api/payment/webhook \
  -H "Content-Type: application/json" -d '{"order_id":"INV-TEST","status":"PAID"}'

# ② header ខុស → ត្រូវបាន 401
curl -s -o /dev/null -w "%{http_code}\n" -X POST $BASE/api/payment/webhook \
  -H "Content-Type: application/json" -H "x-webhook-secret: wrong" \
  -d '{"order_id":"INV-TEST","status":"PAID"}'

# ③ header ត្រូវ + order មិនស្គាល់ → ត្រូវបាន 404
curl -s -o /dev/null -w "%{http_code}\n" -X POST $BASE/api/payment/webhook \
  -H "Content-Type: application/json" -H "x-webhook-secret: $SECRET" \
  -d '{"order_id":"INV-DOES-NOT-EXIST","status":"PAID"}'

# ④ header ត្រូវ + គ្មាន order_id → ត្រូវបាន 400
curl -s -o /dev/null -w "%{http_code}\n" -X POST $BASE/api/payment/webhook \
  -H "Content-Type: application/json" -H "x-webhook-secret: $SECRET" -d '{}'
```

**លទ្ធផលរំពឹង៖** `401`, `401`, `404`, `400`

> បើ ③ ត្រឡប់ **503** ជំនួស 404 → secret មិនត្រូវបានផ្ទុក (restart មិនជោគជ័យ ឬ `.env` ខុសកន្លែង)។

### ៤.៣ តេស្ត End-to-End ពិត (សំខាន់បំផុត)

1. បើក Bot → `💳 Buy VIP` → ជ្រើស `$1` → ទទួល KHQR
2. ស្កេនបង់ប្រាក់ពិតចំនួន **$1.00**
3. មិនចាំបាច់ចុច "ពិនិត្យការទូទាត់" — រង់ចាំ webhook
4. រំពឹង៖ ទទួលសារ `🎉 អបអរសាទរ!` + Invite Link ក្នុង **១–១០ វិនាទី**
5. ពិនិត្យ log៖
   ```
   🔔 ទទួលបាន Webhook ពី Payment Gateway: {"order_id":"INV-...","status":"PAID"}
   ✅ សមាជិកភាពត្រូវបាន Activate ដោយជោគជ័យ...
   🔗 បានបង្កើត One-Time Invite Link...
   ```

> 💡 សម្រាប់ការតេស្តដោយមិនបង់ប្រាក់ពិត៖ បង្កើត payment `PENDING` ក្នុង DB រួចហៅ webhook ដោយដៃជាមួយ `order_id` នោះ — នឹងទទួល 200 និង Activate។ សូមលុប record នោះចេញក្រោយតេស្ត។

---

## ៩. អ្វីកើតឡើងបើមិនកំណត់ (Degraded Mode)

| មុខងារ | ស្ថានភាព |
|---|---|
| បង្កើត KHQR | ✅ ដំណើរការធម្មតា |
| ប៊ូតុង "🔄 ពិនិត្យការទូទាត់" | ✅ ដំណើរការ (poll gateway) |
| Webhook ស្វ័យប្រវត្តិ | ❌ **បិទ** (503) |
| Invite Link ស្វ័យប្រវត្តិពេលបង់ប្រាក់ | ❌ ត្រូវរង់ចាំ user ចុចប៊ូតុង |
| Admin `/api/payment/check` | ✅ ដំណើរការ |

**សេចក្ដីសន្និដ្ឋាន៖** មិនបាត់ចំណូលទាំងស្រុងទេ ប៉ុន្តែ **បទពិសោធន៍អតិថិជនយឺត** (ត្រូវចុចដោយដៃ) និងអាចបាត់ការលក់ពីអ្នកដែលមិនចុច។

> ✅ ដូច្នេះ ការកំណត់ secret មិនមែនជា "nice to have" ទេ — វាជា **លក្ខខណ្ឌនៃប្រព័ន្ធស្វ័យប្រវត្តិ ១០០%** ដែលជាគោលបំណងដើមរបស់គម្រោង។

---

## ១០. ការបង្វិល Secret (Rotation)

ធ្វើរៀងរាល់ **៣–៦ ខែ** ឬភ្លាមៗបើសង្ស័យលេចធ្លាយ។

```
① បង្កើត secret ថ្មី (openssl rand -hex 32)
        ▼
② កំណត់ secret ថ្មីនៅ Gateway  ← ធ្វើមុន!
        ▼
③ កែ .env (root និង/ឬ backend) ជា secret ថ្មី
        ▼
④ restart backend
        ▼
⑤ តេស្ត §៨.២ និង §៨.៣
```

**ហេតុអ្វីត្រូវកំណត់នៅ Gateway មុន?** ព្រោះរវាងជំហាន ② និង ④ មានចន្លោះពេលខ្លី៖
- បើ Gateway ថ្មី + Backend ចាស់ → 401 (webhook បាត់ប៉ុន្មាននាទី)
- បើ Gateway ចាស់ + Backend ថ្មី → 401 ដូចគ្នា

**ដំណោះស្រាយគ្មាន downtime (ជម្រើស):** កែកូដឱ្យទទួលយក secret ២ (បច្ចុប្បន្ន + ថ្មី) ក្នុងអំឡុងពេលផ្លាស់ប្ដូរ — ត្រូវការការអនុម័តបន្ថែម។

---

## ១១. ដោះស្រាយបញ្ហា (Troubleshooting)

| រោគសញ្ញា | មូលហេតុទំនង | ដំណោះស្រាយ |
|---|---|---|
| Webhook តែងតែ **503** | env ទទេ | `docker compose exec backend printenv PAYMENT_WEBHOOK_SECRET` |
| 503 ក្នុង Docker តែ local ដំណើរការ | កែតែ `backend/.env` | កែ `.env` root ផង |
| 503 ក្រោយ restart | `docker compose restart` មិនផ្ទុក env ថ្មី | ប្រើ `up -d --force-recreate backend` |
| **401** ទោះ Gateway ផ្ញើមក | header មិនត្រូវឈ្មោះ / មានដកឃ្លា | ត្រូវជា `x-webhook-secret` គ្មាន space ជុំវិញតម្លៃ |
| **400 Amount mismatch** | Gateway ផ្ញើ `amount` ជា string ឬខុស | ពិនិត្យ log `gateway=... db=...` |
| **404 Unknown order_id** | `bill_number` មិនត្រូវនឹង `orderId` | ពិនិត្យ mapping នៅ Gateway |
| 200 តែគ្មានសារទៅ user | Bot ត្រូវ user block | មើល log `⚠️ បរាជ័យក្នុងការផ្ញើសារ Invite` |
| សារមក ២ ដង | Webhook retry ពី Gateway | ធម្មតា — F2 ការពារការបន្ថែមថ្ងៃស្ទួនរួចហើយ |

### កន្លែងមើល Log
```bash
docker compose logs -f backend | grep -E "Webhook|PAYMENT_WEBHOOK|Activate|Invite"
```

---

## ១២. Rollback (បើមានបញ្ហាធ្ងន់ធ្ងរ)

| កម្រិត | សកម្មភាព | ផលប៉ះពាល់ |
|---|---|---|
| ស្រាល | ដក header នៅ Gateway ចេញ | webhook ត្រឡប់ 401 (មិន activate) |
| មធ្យម | ត្រឡប់ទៅប៊ូតុង "ពិនិត្យការទូទាត់" ជាវិធីសំខាន់ | ដំណើរការ ប៉ុន្តែយឺត |
| ធ្ងន់ | `git revert a33085e` | ⚠️ **បើកចន្លោះប្រហោងវិញ** — មិនណែនាំ |

> ការត្រឡប់ F1 មានន័យថាត្រឡប់ទៅស្ថានភាពដែលអ្នកណាក៏អាចបង្កើត VIP ដោយឥតបង់ប្រាក់។ ជាជម្រើស សូមជួសជុល secret ជំនួសការ revert។

---

## ១៣. បញ្ជីត្រួតពិនិត្យ (Acceptance Checklist)

- [ ] Secret បង្កើតដោយ `openssl rand -hex 32` (៦៤ តួ)
- [ ] ដាក់ក្នុង `.env` ត្រូវកន្លែង (§៦)
- [ ] `printenv` ក្នុង container បង្ហាញតម្លៃត្រឹមត្រូវ
- [ ] Gateway កំណត់ header `x-webhook-secret` រួច
- [ ] Backend restart រួច (`--force-recreate`)
- [ ] តេស្ត ④ ករណី → `401 / 401 / 404 / 400`
- [ ] តេស្តបង់ប្រាក់ពិត $1 → ទទួល Invite Link ស្វ័យប្រវត្តិ
- [ ] តេស្ត webhook ស្ទួន → មិនបន្ថែមថ្ងៃ (F2)
- [ ] Secret រក្សាទុកក្នុង Password Manager
- [ ] Secret **មិន** មានក្នុង git (`git check-ignore .env`)

---

## ១៤. ឯកសារពាក់ព័ន្ធ

| ឯកសារ | មាតិកា |
|---|---|
| `SPEC.md` §៩ | Findings F1–F26 ពេញលេញ |
| `FIX_SPEC.md` §៧ | Fix Log + ជំហាន deploy សង្ខេប |
| `backend/src/api/routes/payment.js` | កូដ Webhook (F1) |
| `backend/tests/webhookSecurity.test.js` | ៧ tests សម្រាប់ contract នេះ |

---

*ឯកសារនេះជាការបញ្ជាក់ប្រតិបត្តិការ (operational spec)។ ខ្ញុំមិនទាន់បានកែ `.env` ពិតរបស់អ្នកទេ — បើអ្នកចង់ ខ្ញុំអាចបង្កើត secret និងដាក់ចូល `.env` ជូនដោយស្វ័យប្រវត្តិ។*
