# Telegram Bot & Admin Dashboard (Full-Stack Monorepo)

ប្រព័ន្ធគ្រប់គ្រង Telegram Bot និងគេហទំព័រ Admin Dashboard ពេញលេញ រៀបចំឡើងដោយប្រើប្រាស់ស្ថាបត្យកម្ម Monorepo ជាមួយ **Docker Compose** ត្រៀមរួចជាស្រេចសម្រាប់ Hosting លើ **AWS**។

---

## 📁 រចនាសម្ព័ន្ធ Folder (Project Structure)
```text
Telegram_bot_NIKA/
├── backend/                       # ⚙️ Telegram Bot (Telegraf) + REST API (Express.js) + Prisma ORM
│   ├── src/
│   │   ├── api/                   # REST API endpoints (/api/stats, /api/users, /api/thumbnails)
│   │   ├── handlers/              # Bot commands (/start, /help, /profile, ...)
│   │   ├── services/              # Business logic (userService, videoThumbnailService)
│   │   ├── database/              # PostgreSQL Prisma Client
│   │   └── index.js               # Main entry point (Bot + API Server)
│   ├── prisma/schema.prisma       # Database Models (User, VideoThumbnail)
│   └── Dockerfile
│
├── frontend-admin-dashboard/      # 🖥️ Web Admin Dashboard (React + Vite)
│   ├── src/
│   │   ├── App.jsx                # Dashboard UI (Stats Cards, Users Table, Thumbnails Table)
│   │   └── main.jsx
│   └── Dockerfile
│
├── docker-compose.yml             # 🐳 Orchestration (PostgreSQL + Backend + Frontend)
└── README.md
```

---

## 🚀 របៀប Setup & ដំណើរការ (Quick Start)

### ជម្រើសទី ១៖ ដំណើរការដោយប្រើ Docker Compose (ណែនាំខ្លាំងបំផុត - All-in-One)
1. បើកឯកសារ `.env` រួចដាក់ `BOT_TOKEN` របស់អ្នកពី [@BotFather](https://t.me/BotFather)
2. វាយ Command តែមួយគត់៖
   ```bash
   docker compose up --build -d
   ```
3. បើក Browser៖
   * **Admin Dashboard:** `http://localhost:3000`
   * **Backend REST API:** `http://localhost:5000/api/stats`
   * **Telegram Bot:** ដំណើរការ និងស្ដាប់ទទួលសារ 24/7!

---

### ជម្រើសទី ២៖ ដំណើរការ Local Development (ដោយដៃ)

#### ១. ដំណើរការ Backend:
```bash
cd backend
npm install
npm run dev
```
*(ដំណើរការទាំង Telegram Bot និង REST API លើ Port 5000)*

#### ២. ដំណើរការ Frontend Dashboard:
```bash
cd frontend-admin-dashboard
npm install
npm run dev
```
*(បើកមើល Dashboard លើ `http://localhost:3000`)*

---

### 🗄️ Database Migrations (Prisma)

គម្រោងនេះប្រើ **Prisma Migrate** (មិនមែន `db push` ទេ) ដើម្បីឱ្យការផ្លាស់ប្ដូរ Schema មានប្រវត្តិ និងអាចរមៀលត្រឡប់បាន។

**នៅ Local (បង្កើត migration ថ្មី):**
```bash
cd backend
npx prisma migrate dev --name add_my_field   # កែ schema → បង្កើត SQL + អនុវត្ត
npx prisma migrate status                    # ពិនិត្យស្ថានភាព
```

**នៅ Production (Docker):**
```bash
docker compose up -d --build backend        # CMD រត់ `prisma migrate deploy` ស្វ័យប្រវត្តិ
```

**⚠️ បើ Database មានស្រាប់** (បង្កើតពី `prisma db push` ជំនាន់ចាស់) ត្រូវ **Baseline** ម្ដងគត់ ដើម្បីកុំឱ្យ migrate បង្កើត table ស្ទួន៖
```bash
docker compose exec backend npx prisma migrate resolve --applied 20261201100000_init
```

> កុំកែឯកសារក្នុង `prisma/migrations/` ដោយដៃ — បង្កើតថ្មីតាមរយៈ `migrate dev` ជានិច្ច។

