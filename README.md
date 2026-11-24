# Telegram Welcome Bot (with PostgreSQL & Docker)

Telegram Bot បែប Professional បង្កើតឡើងដោយប្រើប្រាស់ **Node.js (Telegraf)**, **PostgreSQL (Prisma ORM)** និង **Docker** រៀបចំរួចជាស្រេចសម្រាប់ Hosting លើ **AWS**។

---

## 🛠️ បច្ចេកវិទ្យាប្រើប្រាស់
- **Runtime:** Node.js v20+ (ES Modules)
- **Framework:** Telegraf
- **Database:** PostgreSQL
- **ORM:** Prisma v6
- **Containerization:** Docker & Docker Compose

---

## 🚀 របៀប Setup & ដំណើរការ (Quick Start)

### ជម្រើសទី ១៖ ដំណើរការដោយប្រើ Docker (ងាយស្រួលបំផុត & ស័ក្តិសមសម្រាប់ AWS)

គ្រាន់តែមាន **Docker Desktop** (ឬ Docker នៅលើ AWS EC2)៖

1. បើកឯកសារ `.env` រួចកំណត់ `BOT_TOKEN` របស់អ្នកពី [@BotFather](https://t.me/BotFather)៖
   ```env
   BOT_TOKEN=your_telegram_bot_token_here
   ```

2. ដំណើរការ Command តែមួយគត់៖
   ```bash
   docker compose up --build -d
   ```
   *Docker នឹងដំឡើង PostgreSQL Database, បង្កើត Table ដោយស្វ័យប្រវត្តតាមរយៈ Prisma, និងដំណើរការ Bot ភ្លាមៗ!*

3. មើល Logs របស់ Bot៖
   ```bash
   docker compose logs -f bot
   ```

4. បិទដំណើរការ៖
   ```bash
   docker compose down
   ```

---

### ជម្រើសទី ២៖ ដំណើរការ Local ដោយមិនប្រើ Docker (Manual Setup)

ប្រសិនបើអ្នកមាន PostgreSQL ដំឡើងលើកុំព្យូទ័រស្រាប់៖

1. ដំឡើង Dependencies៖
   ```bash
   npm install
   ```

2. កំណត់ `.env`៖
   ```env
   BOT_TOKEN=your_telegram_bot_token
   DATABASE_URL="postgresql://postgres:password@localhost:5432/telegram_bot_db?schema=public"
   ```

3. បង្កើត Tables ក្នុង Database ដោយប្រើ Prisma៖
   ```bash
   npx prisma db push
   ```

4. បើកមើល ឬកែសម្រួលទិន្នន័យតាមរយៈ Prisma Studio (UI Dashboard)៖
   ```bash
   npx prisma studio
   ```

5. ដំណើរការ Bot៖
   ```bash
   npm run dev
   ```

---

## ☁️ ការដាក់ឱ្យដំណើរការលើ AWS (AWS Deployment Guide)

1. **បង្កើត AWS EC2 Instance** (ជ្រើសរើស Ubuntu 24.04 LTS, ប្រភេទ `t3.micro` ឬ `t4g.small`)
2. **ដំឡើង Docker & Docker Compose** លើ EC2៖
   ```bash
   sudo apt update
   sudo apt install docker.io docker-compose-v2 -y
   sudo usermod -aG docker $USER
   ```
3. **Upload / Git Clone** គម្រោងនេះទៅកាន់ EC2
4. បង្កើត `.env` រួចដាក់ `BOT_TOKEN`
5. ដំណើរការ៖
   ```bash
   docker compose up -d
   ```
   *Bot របស់អ្នកនឹងដំណើរការ 24/7 ជាប់រហូតលើ AWS!*
