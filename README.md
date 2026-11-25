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
